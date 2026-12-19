# arch-canvas

arch-canvas draws a code-grounded architecture map of a repository on an Excalidraw canvas. C1 ships four bundled maps. Every box cites file and line at a pinned commit.

The public site makes no model calls and holds no API keys.

## Quickstart

```
pnpm i && pnpm dev
```

```
pnpm test
```

`pnpm test` runs unit and integration tests. End-to-end tests are `pnpm build && pnpm test:e2e`.

## Metrics

Numbers below come from `metrics/latest.json` after `pnpm metrics`.

| repo | precision | recall | citation validity | determinism | unique labels | scope size |
|---|---|---|---|---|---|---|
| fastapi | 0.933 | 1.000 | 1.000 | true | 42 | 8 |
| hono | 1.000 | 1.000 | 1.000 | true | 41 | 8 |
| fastify | 1.000 | 1.000 | 1.000 | true | 40 | 6 |
| flask | 0.912 | 1.000 | 1.000 | true | 40 | 8 |
| overall | 0.945 | 1.000 | 1.000 | true |  |  |

C1.1 targets are precision >= 0.90 and recall >= 0.80. Scores use only edges whose endpoints sit inside the labeled scope. Fastify's trimmed tree has 6 source directories, so its scope is 6 modules.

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

## Audit

`pnpm audit --prod --audit-level high` passes after pnpm overrides for nanoid and lodash-es pulled in by Excalidraw 0.18.1.
