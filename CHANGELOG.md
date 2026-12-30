# Changelog

## Unreleased

- New interface: the map in the middle, what is on it to the left, and the source lines behind the selected part to the right.
- The proof panel shows the cited code itself, not only a link to it.
- Turn folders, routes, stores and packages on or off. Packages start hidden when there are more than 12.
- Long columns of boxes wrap, and boxes with no links are packed below, so a bundled map fits on one screen at a readable size.
- The map opens view-only. "Draw on it" turns the Excalidraw tools on.
- Links from a folder to itself are no longer drawn.

## C3.2

- Bundled source loading reads the `.gz` copy and rejects an HTML 200 fallback, so `read_span` and re-derive see real source on preview and SPA hosts.
- Dist prune finds the large shared chunk by a stable name pattern, so `NODE_ENV=test` builds stay under 10 MB.
- Re-derive e2e checks require a status that starts with `match`.
- Importing an `.excalidraw` file clears the previous source cache.
- `vite preview` sends the Content-Security-Policy header.

## C3.1

- Anthropic follow-up turns put every `tool_result` for one assistant tool-use turn in one user message.
- `find_paths` walks simple paths only, caps hops, results, and explored states, and returns quickly when the target is unreachable on a cyclic graph.
- `validatePath` keeps only a connected chain of evidenced edges.
- The mock eval provider drives the real tool loop and builds its answer from tool results.
- A malformed `.excalidraw` import shows a typed error and does not throw an uncaught page error.
- CSP ships as a meta tag and as response-header files for Vercel and Cloudflare Pages.
- Ollama tool results include `tool_name`.

## C3

- Provider settings store a visitor key in `sessionStorage` by default. Remember writes `localStorage`. Forget key clears both.
- Trace a flow runs a read-only tool loop, drops unknown edge ids, animates verified hops, and lists unverified hops.
- Export and reopen `.excalidraw` keep `customData` ids and never include the key.
- CSP meta tag limits scripts to this origin and limits connect targets to GitHub, the CDNs, the three provider APIs, and loopback Ollama.
- README records this round's metrics, Lighthouse scores, and the Ollama browser check.
- `pnpm trace-eval:mock` scores 20 labeled questions against a scripted model.

## C2.2

- Arrows use the final node positions after expand, collapse, and manual moves.
- Position restore is scoped to one `owner/repo@sha`. An empty previous scene does not restore positions.
- The repo byte cap counts fetched UTF-8 bytes when the tree omits size.
- An invalid URL cancels an in-flight paste. A jsDelivr timeout falls back to raw.

## C2.1

- Expand and collapse redraw the Excalidraw scene through `updateScene`.
- A slower earlier paste cannot replace a newer map.
- Cache hits keep the trimmed file list. Branch opens re-resolve the SHA. Hung fetches time out. Cache write failures still draw the map.
- Manual node moves survive collapse and expand.

## C2

- Paste a public GitHub URL to load a repo. The loader resolves the ref to a SHA, lists the tree, and fetches files by SHA.
- IndexedDB cache keyed by `owner/repo@sha`. A second open of the same URL makes 0 network calls. Clear cache is on the toolbar.
- ELK layered layout with collapsible module groups. Scene regeneration keeps manual moves of existing nodes.
- Inspector links for loaded repos use the resolved SHA. Trimmed and skipped files show in the inspector.
- Shared collector rules for the bundle script and the loader.

## C1.2

- Metrics score every labeled edge, including package edges, against a declared file list.
- Citation tokens match as whole tokens on the span start line. Module spans use the same 30-line cap.
- Hono files that the TypeScript grammar flags on overload signatures still emit facts when delimiters are balanced.
- `Map.get` and `axios.get` are not routes. Flask example imports of `flask` stay package edges.
- FastAPI `settings.API_V1_STR` resolves from the config literal. Unresolved prefixes stay on the graph and show in the inspector.
- Store definitions do not create writes edges.
- First paint does not start a parser worker. Re-derive starts the worker.
- Production fonts ship Excalifont and Virgil only. The build drops unused Excalidraw locale and diagram chunks.

## C1.1

- The page can re-derive a bundled graph in the browser. Grammars load only for languages present in that repo.
- Flask tuple and list `methods`, Python parent-package imports, JSONC tsconfig paths, parse-error skipping, and literal route prefixes.
- Hand labels, tight citation checks, and `pnpm metrics` re-extraction.
- Inspector filter lists every node. End-to-end tests are split per claim.

## C1

- Static Vite + React site with Excalidraw canvas, bundled-repo picker, and a URL bar that says public URLs arrive in C2.
- web-tree-sitter worker parser, TS/JS and Python extractors, deterministic graph builder with evidence.
- Bundled graphs for fastapi/full-stack-fastapi-template, honojs/hono, fastify/fastify, and pallets/flask.
- Hand labels, `pnpm metrics`, and GitHub Actions CI.
