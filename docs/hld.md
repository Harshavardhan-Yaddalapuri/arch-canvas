# arch-canvas C2 high-level design

This is the C2 plan. C2 covers spec milestone M3: load a public GitHub repo from a pasted URL, cache it, lay the graph out with ELK, draw a hand-drawn Excalidraw scene, and inspect file:line evidence. C1 already ships bundled maps, the parser worker, extractors, and the graph builder.

## Problem and users

Architecture diagrams are drawn by hand and go stale. A new engineer reads the README picture, then finds the code disagrees. Tools that ask a model to guess the structure are not reproducible and cost a model call per repo.

Users:

- Engineers onboarding to an unfamiliar repo
- Reviewers checking what a change touches
- OSS maintainers who keep architecture docs current

C2 adds the paste-a-URL path. The visitor pastes a public GitHub URL. The page resolves the ref to a commit SHA, fetches source, parses in the existing worker, lays the graph out, and draws the map. A second open of the same `owner/repo@sha` hits IndexedDB and makes 0 network calls.

## Requirements

### Functional (C2)

- URL bar accepts `owner/repo`, `https://github.com/owner/repo`, and `.../tree/<ref>`
- Resolve the ref to a commit SHA and list the tree in at most 2 unauthenticated `api.github.com` calls per new repo
- Fetch files by SHA from `cdn.jsdelivr.net/gh/owner/repo@sha/path`, with `raw.githubusercontent.com` fallback
- Bound fetch concurrency
- Filter to TS/JS/Python source with the same collector rules the bundle script uses, through one shared function
- Per-file and per-repo size caps, with a trimmed notice
- Typed errors for private or missing repos (404), rate limits (403/429 with reset time), truncated trees, oversized repos, and network failure
- IndexedDB cache keyed by `owner/repo@sha` for tree, file bytes, and graph JSON
- Second open of the same `owner/repo@sha` makes 0 network calls
- Size-bounded LRU eviction and a clear-cache control
- Parse loaded files in the existing worker and build the graph with the same builder
- Progress for files fetched and files parsed
- ELK.js layered layout with module groups, collapse and expand, deterministic for the same graph
- Excalidraw scene generator, hand-drawn style, node and edge ids in `customData`
- Regeneration keeps the user's manual moves of existing nodes
- Inspector works for loaded repos and bundled repos. Links pin to the resolved SHA. The panel shows `prefixUnresolved` and trimmed or skipped-file notices
- Bundled first diagram stays at or under 3 s
- Mid-size public repo cold load target is 15 s on broadband. Measure once by hand. Never in CI

### Non-functional

- <= 2 GitHub API calls per new repo
- 0 GitHub, jsDelivr, or raw.githubusercontent.com requests for bundled repos
- $0 server spend. No LLM key. No model calls
- Production build is a plain static `dist/` under 10 MB
- Fetched repo source is untrusted

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app + URL bar + bundled picker]
    L[repo loader]
    IDB[(IndexedDB cache)]
    BA[bundled graph JSON + trimmed source]
    W[Web Worker: web-tree-sitter]
    X[extractors TS/JS + Python]
    G[graph builder]
    Y[ELK.js layout worker]
    S[scene generator]
    C[Excalidraw canvas]
    I[inspector]
  end
  GH[api.github.com: commit + tree]
  CDN[cdn.jsdelivr.net]
  RAW[raw.githubusercontent.com]

  UI --> BA
  UI --> L
  L --> IDB
  L --> GH
  L --> CDN
  L --> RAW
  BA --> Y
  L --> W --> X --> G --> Y --> S --> C
  C --> I
```

Bundled repos still load committed graph JSON for first paint. Pasted URLs go through the loader. Both paths share layout, scene generation, and the inspector.

## Key decisions

| Decision | Choice | Rejected |
|---|---|---|
| Hosting shape | Static `dist/` only | Zip proxy, server parse |
| GitHub calls | One commit resolve, one recursive tree | Contents API per directory |
| File bytes | jsDelivr by SHA, raw fallback | GitHub blobs API (counts against the API limit) |
| Collector | Shared `keepCollectedFile` / `skipDirName` used by bundle and loader | Duplicate skip lists |
| Cache | IndexedDB, key `owner/repo@sha`, LRU by byte size | localStorage, Cache API only |
| Layout | elkjs layered, left to right, compound groups, elk-worker.min.js | Keep the C1 grid. dagre unused unless ELK fails to load |
| Groups | First path segment of each module. Default collapsed | One node per file |
| Scene | `graphToScene` writes Excalidraw elements with `customData.archId` | Keep skeleton-only drawing |
| Manual moves | Match previous elements by `customData.archId` and keep `x`,`y` | Re-layout every node on expand |
| Parse progress | Worker parse in batches of 16 files, with `done/total` after each batch | New worker protocol in this milestone |
| Token | No visitor GitHub token in C2 | Optional token UI |
| Skills | `.agents/` gitignored | Commit skill libraries |

Ambiguity calls, simplest reading:

- Per-file cap is 1_000_000 bytes, matching the bundle collector. A larger file is skipped and listed in the trimmed notice.
- Per-repo cap is 12_000_000 source bytes or 800 kept source files. Crossing either cap is the typed `oversized` error. The map does not draw a partial oversized repo.
- Fetch concurrency is 8.
- IndexedDB budget is 50_000_000 bytes. Eviction drops least-recently-used snapshots until the store is under budget.
- A pasted branch or `HEAD` URL re-resolves the SHA on every open with 1 commits call. If that call fails offline or rate-limited, the loader uses the cached SHA and the UI says `may be stale`. A full 40-character SHA skips the commits call. A snapshot hit for that SHA fetches 0 files.
- `layoutGraph(graph, collapsed)` returns a Promise because ELK is async. Tests await it.
- Default view collapses every module group. Expand shows the modules in that group.
- Group id is the first path segment of the module directory. Root modules use `.`.
- `graphToScene` is the scene seam.
- A 40-character hex ref is treated as a commit SHA. The loader skips the commits call and requests the tree for that SHA. A missing SHA then fails on the tree request.
- `/tree/<ref>` takes the rest of the path as the ref, including slashes. `/tree/main/src` is the ref `main/src`. The path segment is decoded once before the commits URL encodes it.
- Every GitHub and CDN fetch uses a 15 s AbortSignal. A hung request fails with typed `timeout`.
- HTTP 409 on the commits or tree call is typed `empty`. HTTP 403 without `x-ratelimit-reset` is still typed `rateLimited`.
- Zip proxy, visitor token, BYOK, and export stay out of C2.
- Live mid-size timing is a manual measurement recorded in `docs/build-log.md`. CI never calls GitHub.

## Load path

1. `parseRepoUrl` turns the paste into `{owner, repo, ref?}`.
2. For a branch or `HEAD` ref, re-resolve the SHA. For a 40-character SHA, use that SHA.
3. Look up the snapshot by `owner/repo@sha`. On a hit, reuse files, trimmed list, and graph.
4. On miss: `GET /repos/{owner}/{repo}/git/trees/{sha}?recursive=1` after the resolve call when one was needed.
5. Filter the tree with the shared collector. Apply size caps. If the tree omits `size`, enforce the 1 MB cap on the fetched body.
6. Fetch kept files with concurrency 8 from jsDelivr. On jsDelivr failure, fetch that file from raw.githubusercontent.com.
7. Parse files in worker batches of 16 and report parse `done/total` after each batch. Build the graph. Store files, trimmed list, and graph. The snapshot `tree` field holds the kept files written with the graph.
8. Layout with ELK. `updateScene` redraws Excalidraw. Inspector links use the resolved SHA.

## Scaling and failure modes

- Visible nodes stay at or under 150. Collapsed groups keep most repos under that cap. The graph builder still caps at 150 nodes by evidence count.
- Parse errors in one file do not stop the rest. The path is listed in `graph.errors` and `graph.meta.skipped`.
- Truncated GitHub tree: typed error. The loader does not draw a partial tree.
- Rate limit: typed error that includes the reset time from `x-ratelimit-reset` when GitHub sends it.
- jsDelivr miss, error, or timeout: retry that file on raw.githubusercontent.com. If both fail, typed network error. A user abort does not fall back.
- Worker crash: the UI shows the error and keeps the last good map.
- Cache quota or IndexedDB failure: load continues without cache. The UI can still draw.
- ELK failure: fall back to the C1 grid so a map still appears. Record the fallback in the load status.

## Trust boundaries

- Fetched repo source is untrusted. The worker parses it with tree-sitter and never executes it.
- Bundled source is committed and treated as untrusted input to the same parser.
- The loader talks only to `api.github.com`, `cdn.jsdelivr.net`, and `raw.githubusercontent.com`.
- GitHub rate limits are a failure mode. The page shows the typed error. It does not retry in a loop.
- C2 has no keys. Future BYOK keys stay in the browser and never enter URLs, exports, or logs.
- The public site makes no model-provider requests.

## Test seams

- `parseRepoUrl(input): {owner, repo, ref?} | {error}`
- `createLoader(deps: {fetch, cache, now})` with `load(owner, repo, ref?, onProgress) -> Promise<LoadedRepo>`
- `createRepoCache(idb)` with get/put/evict
- `layoutGraph(graph, collapsed: Set<string>): Layout`
- `graphToScene(graph, layout, previous?: ExcalidrawElement[])`
- Recorded GitHub and CDN fixtures. No live GitHub in CI
- Playwright against `vite preview` of `dist/`, with GitHub and jsDelivr mocked at the network layer

## Done predicate

C2.2 is done only when a fresh clone, the README quickstart, and the full suite pass, CI on the PR is green, and the merge commit is tagged `c2.2`.
