# arch-canvas C3.2 high-level design

This is the C3.2 plan. C3 covers spec milestone M4: BYOK trace a flow, `.excalidraw` export and reopen, metrics in the README, and a local Lighthouse run. C3.2 fixes bundled source loading on SPA hosts, dist prune under `NODE_ENV=test`, import source-cache reuse, and the preview CSP header. C1 and C2 already ship bundled maps, the parser, the graph builder, public URL loading, ELK layout, and the inspector.

## Problem and users

Architecture diagrams are drawn by hand and go stale. A new engineer reads the README picture, then finds the code disagrees. Tools that ask a model to guess the structure are not reproducible and cost a model call per repo.

Users:

- Engineers onboarding to an unfamiliar repo
- Reviewers checking what a change touches
- OSS maintainers who keep architecture docs current

C3 adds a visitor-owned key. The visitor stores a provider key in the browser, asks how a request moves through the drawn graph, and watches verified hops animate. The same page exports and reopens an `.excalidraw` file. The public site still holds no server key and makes no model call until the visitor enters a key or points at local Ollama.

## Requirements

### Functional (C3)

- Provider settings: OpenRouter, OpenAI, Anthropic, and local Ollama
- Model id field. Ollama base URL defaults to `http://localhost:11434`
- Key lives in `sessionStorage` by default. "Remember on this device" writes `localStorage`. Forget key clears both
- Keys never enter URLs, hashes, exports, logs, console, errors, or analytics
- Settings panel explains `OLLAMA_ORIGINS`
- Strict Content-Security-Policy with no third-party scripts
- Trace a flow: tool-calling loop over read-only graph tools, turn cap, `read_span` size cap, cancel
- Client drops unknown edge ids, checks hop evidence, animates the verified path, lists unverified hops
- Typed errors: no key, 401, 429, network or CORS, malformed tool call, turn cap
- Export `.excalidraw` and reopen it so the scene and inspector mapping return
- `pnpm metrics` numbers, bundled first-diagram time, cold mid-size load, GitHub calls per new repo, dist bytes
- Local Lighthouse mobile run against `vite preview` of `dist`
- Trace eval harness with 20 labeled questions. CI runs a scripted mock model only

### Non-functional

- $0 server LLM spend. No real model key in this repo or this run
- Tests mock providers at the network layer
- Production build stays a plain static `dist/` under 10 MB
- Model output is untrusted
- Existing C1 and C2 tests stay green

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app + URL bar + bundled picker]
    L[repo loader + IndexedDB cache]
    W[Web Worker: web-tree-sitter parser]
    X[extractors TS/JS + Python]
    G[graph builder + evidence]
    Y[ELK.js layout]
    S[Excalidraw scene generator]
    C[Excalidraw canvas]
    I[inspector file:line]
    A[BYOK agent loop, read-only graph tools]
    K[(keys in browser storage)]
    E[export and import .excalidraw]
  end
  GH[api.github.com: ref + tree]
  CDN[cdn.jsdelivr.net / raw.githubusercontent.com: files by SHA]
  LLM[visitor provider or local Ollama]

  UI --> L
  L --> GH
  L --> CDN
  L --> W --> X --> G --> Y --> S --> C
  C --> I
  UI --> A
  K --> A
  A --> G
  A --> LLM
  A -->|cited hops| C
  C --> E
  E --> C
```

Bundled maps and pasted URLs still draw with 0 model calls. Trace starts only after the visitor saves a key or selects Ollama.

## Key decisions

| Decision | Choice | Rejected |
|---|---|---|
| Key storage | `createKeyStore` over session and local storage | Cookie, URL, IndexedDB |
| Providers | `createProvider` with injected `fetch` | SDK packages that hide request shape |
| Tools | Pure `graphTools(graph, sourceCache)` | Tools that fetch GitHub during a trace |
| Loop | `runTrace` with injected provider and tools | UI-owned turn loop |
| Path filter | Pure `validatePath` | Trust model edge ids |
| Export | `exportScene` / `importScene` over Excalidraw JSON | PNG or Mermaid in this milestone |
| CSP | Meta tag, `vercel.json`, `public/_headers`, and `vite preview` headers | Header-only CSP, because a static file open still needs the meta tag |
| Skills | `.agents/` gitignored | Commit skill libraries |

Ambiguity calls, simplest reading:

- CSP ships as a meta tag in `index.html`, as a `Content-Security-Policy` header in `vercel.json`, as the same header in `public/_headers`, and as a `vite preview` response header. The strings match. `connect-src` allows `'self'`, `https://api.github.com`, `https://cdn.jsdelivr.net`, `https://raw.githubusercontent.com`, `https://openrouter.ai`, `https://api.openai.com`, `https://api.anthropic.com`, `http://localhost:*`, `http://127.0.0.1:*`, `https://localhost:*`, and `https://127.0.0.1:*`.
- `style-src` keeps `'unsafe-inline'` because Excalidraw injects style tags at runtime. Removing it blocks the canvas.
- `font-src` allows `'self'`, `data:`, and `https://esm.sh` because Excalidraw falls back to that host for Xiaolai. Shipping every Xiaolai chunk would push `dist/` over 10 MB.
- Production HTML loads the hashed module from `/assets/`. There is no `/boot.js`. `script-src 'self'` holds because the page has no inline script. `worker-src` allows `'self'` and `blob:`. `script-src` also allows `'wasm-unsafe-eval'` for tree-sitter.
- Bundled source loading fetches the `.gz` copy first. A 200 HTML fallback is not source. `vite preview` may decode a `.gz` response before the page reads it, so the loader accepts either gzip bytes or decoded source that is not HTML.
- Dist prune drops the large shared chunk by the stable name pattern `chunk-XXXXXXXX-*.js` when that file is over 1 MB. The rule does not use a content hash.
- Importing an `.excalidraw` file clears the previous source cache. A later trace reloads bundled source only when the imported graph matches a bundled repo and SHA.
- Default models: OpenRouter `openai/gpt-4o-mini`, OpenAI `gpt-4o-mini`, Anthropic `claude-3-5-haiku-latest`, Ollama `llama3.2`.
- Ollama needs no key. OpenRouter, OpenAI, and Anthropic refuse to start a trace with an empty key.
- Turn cap is 8. `read_span` returns at most 40 lines and 4000 characters. `find_paths` caps `maxHops` at 8, returns at most 8 paths, and explores at most 4096 states. Each path keeps a visited set, so a path never repeats a node.
- Anthropic follow-up turns put every `tool_result` for one assistant `tool_use` turn in one user message, in call order.
- Ollama tool results include `tool_name`.
- The model returns JSON `{"path":[edge ids],"unverified":[{"from","to"}]}`. Unknown edge ids and asserted hops with no graph edge become unverified and are not drawn.
- A remaining edge with empty evidence is unverified.
- `validatePath` keeps a connected chain. Each kept hop starts where the previous kept hop ended. A real evidenced edge that does not continue that chain is unverified and is not drawn.
- The mock eval provider calls `find_nodes` and `find_paths` through `runTrace` and builds its answer from those tool results. A mock score proves the harness, not tracing accuracy.
- A malformed or hostile `.excalidraw` file shows `invalid excalidraw file` and leaves the current map ready.
- Trace animation paints one verified hop every 250 ms and marks those elements with `customData.traceHop`.
- Bundled source loads on the first trace of that map, from the same origin. First paint still fetches graph JSON only.
- Export writes Excalidraw JSON with `customData.archId` and an `archCanvas.graph` field so reopen can restore inspector mapping. The key is absent.
- Reopen replaces the current scene from the file. A later repo load draws a fresh map.
- Eval "within one hop" means the predicted edge-id list equals the expected list after one insertion, deletion, or substitution.
- Lighthouse runs locally against `vite preview`. The deployed-URL run stays out of this milestone.
- Cold mid-size timing uses `fastify/fastify` or `Automattic/mongoose`. CI still never calls GitHub.
- Sketch-to-plan stays backlog.

## Trace path

1. Visitor saves provider, model, and key.
2. Visitor asks a question and presses Trace.
3. `runTrace` calls the provider with the five read-only tools.
4. Tool results come from the current graph and cached source.
5. The model returns edge ids. `validatePath` keeps graph edges with evidence that form one connected chain.
6. The canvas animates verified hops. Unverified hops list beside the ask box.

## Trust boundaries

- The visitor key stays in the browser. It is not sent to GitHub, jsDelivr, or this repo.
- Model output is untrusted. The client keeps only graph edge ids whose evidence is present.
- Fetched repo source stays untrusted parser input. `read_span` returns text. The page never executes it.
- CSP blocks third-party scripts and limits `connect-src` to GitHub, the two CDNs, the three provider APIs, and loopback Ollama.
- Any XSS can still read browser storage. CSP and no third-party scripts are the mitigation this milestone ships.

## Test seams

- `createKeyStore(storage: {session, local})` with get, set, forget, remember
- `createProvider(kind, {fetch, baseUrl, apiKey, model})` returning `{chat(messages, tools)}`
- `graphTools(graph, sourceCache)` for the five tools
- `runTrace({provider, tools, question, maxTurns, signal})`
- `validatePath(graph, edgeIds)`
- `exportScene(scene)` / `importScene(json)`
- Playwright with providers mocked by route fixtures

## Done predicate

C3.2 is done only when a fresh clone, the README quickstart, and the full suite pass, CI on the PR is green, and the merge commit is tagged `c3.2`.
