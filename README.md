# arch-canvas

arch-canvas draws a code-grounded architecture map of a repository on an Excalidraw canvas. You can open a bundled map or paste a public GitHub URL. Every box cites file and line at a pinned commit.

The public site makes no model calls and holds no API keys. Trace a flow runs only with your key or local Ollama.

## Quickstart

```
pnpm i && pnpm dev
```

```
pnpm test
```

`pnpm test` runs unit and integration tests. End-to-end tests are `pnpm build && pnpm test:e2e`.

## Paste a public repo

Paste one of these into the URL bar and press Load:

- `owner/repo`
- `https://github.com/owner/repo`
- `https://github.com/owner/repo/tree/<ref>`

The page resolves a branch or `HEAD` ref to a commit SHA on every open, then reads the snapshot for that SHA. A second open of a branch URL makes 1 GitHub commits call and 0 file fetches when the SHA is unchanged. A full 40-character SHA skips the commits call. If the re-resolve fails offline or rate-limited, the page draws the cached SHA and says `may be stale`. Clear cache removes stored snapshots.

## Trace a flow

1. Open Provider settings.
2. Pick OpenRouter, OpenAI, Anthropic, or Ollama.
3. Enter the model id. For Ollama the default base URL is `http://localhost:11434`.
4. Enter your key. The default store is `sessionStorage`. Check Remember on this device to use `localStorage`.
5. Press Save key.
6. Ask a question and press Trace.

Forget key clears the key from session and local storage. The key never enters the URL, the exported file, or the console.

Local Ollama must allow this page origin. Set `OLLAMA_ORIGINS` to the site origin. A browser may also block `http://localhost` from an `https` page. On 2026-12-19, headless Chrome allowed a fetch from `http://127.0.0.1:4173` and from `https://127.0.0.1:4174` to a mock server at `http://localhost:11434`. Both returned HTTP 200.

Export writes `arch-canvas.excalidraw`. Open restores the scene and inspector mapping.

`pnpm trace-eval:mock` runs 20 labeled questions through the trace loop with a scripted mock. The mock calls `find_nodes` and `find_paths` and builds its answer from those tool results. The mock score proves the harness. It does not measure tracing accuracy. A real provider run uses `ARCH_CANVAS_PROVIDER`, `ARCH_CANVAS_MODEL`, and `ARCH_CANVAS_API_KEY` on your machine. The real accuracy number is not yet measured.

The production build writes the same Content-Security-Policy into the HTML meta tag, `dist/vercel.json`, and `dist/_headers`. `vite preview` also sends that policy as a response header.

## Limits

| limit | value |
|---|---|
| GitHub API calls per new repo | 2 for a branch or default branch, 1 for a full SHA |
| fetch timeout | 15 s per request |
| file size | 1,000,000 bytes. Larger files are skipped and listed as trimmed |
| repo size | 12,000,000 source bytes or 800 kept files. Over either cap the load stops with an oversized error |
| fetch concurrency | 8 |
| IndexedDB budget | 50,000,000 bytes, LRU eviction |
| trace turns | 8 |
| `read_span` | 40 lines and 4000 characters |
| `find_paths` hops | 8 |
| `find_paths` results | 8 |
| `find_paths` explored states | 4096 |

Private or missing repos show `repository is private or missing`. Rate limits show the reset time when GitHub sends `x-ratelimit-reset`. Trace errors are `no key`, `provider rejected the key`, `provider rate limit exceeded`, `network or CORS failure`, `malformed tool call`, and `trace hit the turn cap`.

## Metrics

Numbers below come from `metrics/latest.json` after `pnpm metrics` on 2026-12-19.

| repo | precision | recall | citation validity | determinism | unique labels | declared files |
|---|---|---|---|---|---|---|
| fastapi | 1.000 | 1.000 | 1.000 | true | 83 | 17 |
| hono | 1.000 | 1.000 | 1.000 | true | 55 | 37 |
| fastify | 1.000 | 1.000 | 1.000 | true | 51 | 23 |
| flask | 1.000 | 1.000 | 1.000 | true | 71 | 16 |
| overall | 1.000 | 1.000 | 1.000 | true |  |  |

C1.2 targets are precision >= 0.90 and recall >= 0.80. Scores use every labeled edge, including package edges. A predicted edge counts when its evidence path is in the declared file list.

| measure | value | date |
|---|---|---|
| bundled first diagram, fastapi, preview | 910 ms | 2026-12-19 |
| cold loader fetch `fastify/fastify` at `af612e69ae7fcd8bdc797e53922dc11f9066e663`, 71 kept files | 441 ms | 2026-12-19 |
| cold loader fetch `Automattic/mongoose` at `d98b403645b17ac98efaf4d7f1ba39a60655a3c8`, 323 kept files | 1000 ms | 2026-12-19 |
| GitHub API calls per new repo | 2 for a branch, 1 for a full SHA | 2026-12-19 |
| `dist/` bytes, default `pnpm build` | 8961805 | 2026-12-19 |
| `dist/` bytes, `NODE_ENV=test pnpm build` | 9156245 | 2026-12-19 |
| Lighthouse mobile, `vite preview` of `dist` | performance 89-99, accessibility 100, best practices 100 | 2026-12-19 |
| mock trace eval | 20/20 exact. This score proves the harness, not tracing accuracy | 2026-12-19 |
| real trace accuracy | not yet measured |  |

Cold loads are one run each from this machine. CI does not call GitHub. Lighthouse 12.8.2 ran six times on 2026-12-19 against `vite preview` on `http://127.0.0.1:4173`. Performance scores were 89, 89, 99, 90, 90, and 99. Accessibility and best practices were 100 on every run. Both dist builds stayed under 10 MB.

## Docs

- [High-level design](docs/hld.md)
- [Low-level design](docs/lld.md)
- [Data formats](docs/schema.md)
- [Build log](docs/build-log.md)

## Bundled repos

| id | repo | SHA | license |
|---|---|---|---|
| fastapi | fastapi/full-stack-fastapi-template | a79cf1cd4c4b3884b24a9361844726736ae423fb | MIT |
| hono | honojs/hono | aa9467bcdbb4fc82e2b94c12d6d7cf2692c432d6 | MIT |
| fastify | fastify/fastify | af612e69ae7fcd8bdc797e53922dc11f9066e663 | MIT |
| flask | pallets/flask | 49943b5a94413a530761350f04e896f76e8d620e | BSD-3-Clause |

License notices are in `bundled/manifest.json`.

## Credits

Canvas: [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT).

Parser: [tree-sitter](https://github.com/tree-sitter/tree-sitter) and web-tree-sitter 0.27.3 (MIT). Grammars: tree-sitter-typescript 0.23.2, tree-sitter-javascript 0.25.0, tree-sitter-python 0.25.0.

Layout: [elkjs](https://github.com/kieler/elkjs) 0.12.2 (EPL-2.0 OR GPL-3.0-or-later), used unmodified. See `NOTICE`.

## Audit

`pnpm audit --prod --audit-level high` passes after pnpm overrides for nanoid and lodash-es pulled in by Excalidraw 0.18.1. The same command reported 1 low finding on 2026-12-19.
