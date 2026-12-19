# Changelog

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
