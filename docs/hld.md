# arch-canvas C1 high-level design

This is the C1 plan. C1 covers spec milestones M1 and M2: a static site that draws a bundled architecture map, plus the parser, extractors, and graph builder that produce that map.

## Problem and users

Architecture diagrams are drawn by hand and go stale. A new engineer reads the README picture, then finds the code disagrees. Tools that ask a model to guess the structure are not reproducible and cost a model call per repo.

Users:

- Engineers onboarding to an unfamiliar repo
- Reviewers checking what a change touches
- OSS maintainers who keep architecture docs current

C1 ships the first 30 seconds of the product: the page opens on a bundled map, a click shows file:line evidence, and switching bundled repos redraws the map. Public URL loading, ELK layout, and BYOK trace are later milestones.

## Requirements

### Functional (C1)

- Vite + React + TypeScript static site with pnpm
- Excalidraw canvas
- Bundled-repo picker for fastapi/full-stack-fastapi-template, honojs/hono, fastify/fastify, pallets/flask
- URL bar present. It may say that public URLs arrive in C2
- web-tree-sitter 0.27.3 in a Web Worker. Grammars load lazily. Wasm files are served from the static site
- TS/JS and Python extractors that emit FileFacts with a Span on every fact
- Graph builder: modules, import resolution, lifted module edges with counts, route/store/external/queue nodes, Evidence on every node and edge
- Same input produces byte-identical graph JSON
- Bundled graphs and trimmed source committed so the site makes 0 GitHub calls for bundled repos
- Simple deterministic layout
- Inspector with github.com file:line links at the pinned SHA
- Page opens on the FastAPI template map
- Hand labels and `pnpm metrics`
- CI: install, lint, typecheck, unit, integration, Playwright e2e, build, metrics

### Non-functional (spec numbers)

- Bundled diagram in <= 3 s
- <= 2 GitHub API calls per new repo (C2 loader; C1 bundled path uses 0)
- Lighthouse performance >= 85, accessibility >= 90 (measured on a deployed URL in a later milestone; C1 does not deploy)
- $0 server spend
- Deterministic output
- Production build is a plain static `dist/` that deploys to Vercel Hobby or Cloudflare Pages with the build command only

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app + URL bar + bundled picker]
    BA[bundled graph JSON + trimmed source]
    W[Web Worker: web-tree-sitter]
    X[extractors TS/JS + Python]
    G[graph builder]
    Y[simple layout]
    S[scene generator]
    C[Excalidraw canvas]
    I[inspector]
  end
  subgraph C2["later: C2"]
    L[repo loader]
    GH[api.github.com]
    CDN[jsDelivr / raw.githubusercontent.com]
    ELK[ELK.js layout]
  end

  UI --> BA
  BA --> Y --> S --> C
  C --> I
  UI --> W --> X --> G --> Y
  UI -. C2 .-> L
  L -.-> GH
  L -.-> CDN
```

C1 draws committed graph JSON for first paint. The page then offers **Re-derive in browser**, which starts the parser worker, loads only the grammars for languages in that repo, and rebuilds the graph from the bundled source. The rebuilt bytes must match `graph.json`.

## Key decisions

| Decision | Choice | Rejected |
|---|---|---|
| Hosting shape | Static `dist/` only | Any server parse or API |
| Parser | web-tree-sitter 0.27.3, wasm from the site | CDN wasm, server parse |
| Diagram source in C1 | Prebuilt bundled graphs for first paint, plus a browser re-derive | Parse bundled source in the browser before first paint |
| Layout in C1 | Deterministic layered grid | ELK.js (C2). dagre unused |
| Module grouping | Directory of the file. Root files use `.` | One node per file (too many nodes). First-segment grouping (too coarse for hono helpers) |
| Bundle trim | Skip tests, docs, benchmarks, runtime-tests, perf-measures, build, hidden dirs, empty files, files over 1 MB. Keep flask examples | Shipping the full clone |
| Import edges | File import resolved to a file, then lifted to module-to-module with a count | File-level edges on the canvas |
| Evidence | Every node and edge carries spans. An edge with no evidence is dropped | Edges inferred from names alone |
| Labels | `labels/<repo>.json`, written from source before extractor output for that repo | Tuning labels to extractor output |
| Excalidraw | 0.18.1 with pnpm overrides nanoid@3=3.3.18, nanoid@>=4=5.1.16, lodash-es=4.18.1 so `pnpm audit --prod --audit-level high` passes | Leaving mermaid-to-excalidraw unpatched |
| URL bar | Visible, disabled, copy says public URLs arrive in C2 | Hide the bar |
| Skills | Installed under `.agents/` and gitignored | Commit skill libraries |

Ambiguity calls, simplest reading:

- Labels live at `labels/<repo>.json` as the C1 brief says, not `fixtures/labels/`.
- Citation validity requires the token on the span start line, or inside a recorded multi-line span. A span longer than 30 lines fails unless the fact is a definition.
- Metrics precision and recall score every labeled edge, including package edges. A predicted edge counts when its evidence path is in the declared `files` list. `(from, to, kind)` is the key. `pnpm metrics` re-extracts each bundled repo from committed source in shuffled file order and compares bytes with `graph.json`.
- `pnpm bundle` may use the network. CI does not run it.
- Go extraction is out of C1.
- ELK, collapse/expand, loader, BYOK, and export are out of C1.

## Scaling and failure modes

- Visible nodes stay at or under 150 by grouping into modules. A repo that still exceeds the cap keeps the 150 nodes with the most evidence and records the cut in the graph meta.
- Parse errors in one file do not stop the rest. The extractor emits no facts from that file. The path is listed in `graph.errors` and `graph.meta.skipped`.
- Worker crash: the UI shows the error and keeps the last good map.
- Missing bundled asset: the UI shows a load error. It does not fall back to GitHub in C1.
- Grammar wasm 404: parse fails closed with a typed worker error.

## Trust boundaries

- Repo source is untrusted. The worker parses it with tree-sitter and never executes it.
- Bundled source is committed and treated as untrusted input to the same parser.
- C1 has no keys. Future BYOK keys stay in the browser and never enter URLs, exports, or logs.
- The public site makes no model-provider requests.

## Test seams

- `extract(lang, path, source): FileFacts`
- `buildGraph(files, meta): Graph`
- `graphToSkeletons(graph, layout)` is the only scene seam. The page converts those skeletons with Excalidraw.
- Worker messages `{type:'parse', files}` to `{type:'facts'}` or `{type:'error'}`
- `pnpm bundle` on a fixture dir with no network
- Playwright against `vite preview` of `dist/`

## Done predicate

C1.2 is done only when a fresh clone, the README quickstart, and the full suite pass, CI on the PR is green, and the merge commit is tagged `c1.2`. Precision and recall are reported. Citation validity below 100% or a graph determinism mismatch fails CI.
