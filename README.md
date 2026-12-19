# arch-canvas

arch-canvas draws a code-grounded architecture map of a repository on an Excalidraw canvas. You can open a bundled map or paste a public GitHub URL. Every box cites file and line at a pinned commit.

The public site makes no model calls and holds no API keys.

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

## Limits

| limit | value |
|---|---|
| GitHub API calls per new repo | 2 for a branch or default branch, 1 for a full SHA |
| fetch timeout | 15 s per request |
| file size | 1,000,000 bytes. Larger files are skipped and listed as trimmed |
| repo size | 12,000,000 source bytes or 800 kept files. Over either cap the load stops with an oversized error |
| fetch concurrency | 8 |
| IndexedDB budget | 50,000,000 bytes, LRU eviction |

Private or missing repos show `repository is private or missing`. Rate limits show the reset time when GitHub sends `x-ratelimit-reset`.

## Metrics

Numbers below come from `metrics/latest.json` after `pnpm metrics`.

| repo | precision | recall | citation validity | determinism | unique labels | declared files |
|---|---|---|---|---|---|---|
| fastapi | 1.000 | 1.000 | 1.000 | true | 83 | 17 |
| hono | 1.000 | 1.000 | 1.000 | true | 55 | 37 |
| fastify | 1.000 | 1.000 | 1.000 | true | 51 | 23 |
| flask | 1.000 | 1.000 | 1.000 | true | 71 | 16 |
| overall | 1.000 | 1.000 | 1.000 | true |  |  |

C1.2 targets are precision >= 0.90 and recall >= 0.80. Scores use every labeled edge, including package edges. A predicted edge counts when its evidence path is in the declared file list.

Cold load of `fastify/fastify` at `af612e69ae7fcd8bdc797e53922dc11f9066e663` kept 71 files and finished in 6.223 s on 2026-12-19. That tree has 309 source-like blobs. The collector keeps 71 after skipped directories. That measurement is manual. CI does not call GitHub.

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
