# arch-canvas C1 low-level design

This document matches the C1 code.

## Modules

| module | responsibility | public signatures |
|---|---|---|
| `src/types.ts` | shared data shapes | types only |
| `src/lang.ts` | path to language | `langFromPath(path)`, `isSourcePath(path)` |
| `src/parser.ts` | load wasm grammars and parse | `initParser(wasmDir)`, `walk`, `lineSpan` |
| `src/extract.ts` | seam for one file | `extract(lang, path, source): FileFacts` |
| `src/extract/run.ts` | tree-sitter walk | `setParseHandle`, `extractWithParser` |
| `src/parseFiles.ts` | parse a file list | `parseFiles(files, wasmDir)` |
| `src/graph.ts` | resolve imports and emit Graph | `buildGraph(files, meta, tsconfig?)` |
| `src/layout.ts` | deterministic grid | `layoutGraph(graph): Layout` |
| `src/scene.ts` | Excalidraw elements with customData | `graphToScene(graph, layout)` |
| `src/skeletons.ts` | Excalidraw skeleton conversion for the canvas | `graphToSkeletons(graph, layout)` |
| `src/worker/handle.ts` | worker protocol | `handleWorkerMessage(message, wasmDir)` |
| `src/loadBundled.ts` | fetch committed graphs | `loadManifest()`, `loadBundledGraph(id)` |
| `src/github.ts` | citation URLs | `githubBlobUrl(meta, evidence)` |
| `src/App.tsx` | page shell | `App` |
| `scripts/bundle-lib.ts` | parse a directory | `bundleDir`, `collectSources` |
| `scripts/bundle.ts` | fetch pinned repos and write `bundled/` | CLI |
| `scripts/metrics.ts` | precision, recall, citation, determinism | CLI |

## Open page to bundled map

```mermaid
sequenceDiagram
  participant Page
  participant Assets
  participant Layout
  participant Canvas
  Page->>Assets: GET /bundled/manifest.json
  Page->>Assets: GET /bundled/fastapi/graph.json
  Page->>Layout: layoutGraph(graph)
  Page->>Canvas: convertToExcalidrawElements(skeletons)
```

## Switch bundled repo

```mermaid
sequenceDiagram
  participant User
  participant Page
  participant Assets
  User->>Page: select hono
  Page->>Assets: GET /bundled/hono/graph.json
  Page->>Page: layout and redraw
```

## Click node to inspector

```mermaid
sequenceDiagram
  participant User
  participant Inspector
  User->>Inspector: click store node button
  Inspector->>Inspector: list evidence
  Inspector->>User: github.com blob links at pinned SHA
```

C1 inspector uses node buttons that share the same graph ids as canvas elements. Canvas selection wiring is a C2 polish item if Excalidraw click events are needed.

## Worker message contract

Request: `{ type: "parse", files: [{ path, source }] }`

Success: `{ type: "facts", files: FileFacts[] }`

Failure: `{ type: "error", message: string }`

## Load status state machine

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> loading: openRepo
  loading --> ready: graph loaded
  loading --> error: fetch failed
  ready --> loading: switch repo
  error --> loading: switch repo
```

## Testing per module

- extract: `tests/unit/extract.test.ts`
- buildGraph: `tests/unit/graph.test.ts`
- graphToScene: `tests/unit/scene.test.ts`
- worker: `tests/integration/worker.test.ts`
- bundle fixture: `tests/integration/bundle.test.ts`
- page: `e2e/app.spec.ts`
