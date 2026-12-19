# arch-canvas C3 low-level design

This document matches the C3 code.

## Modules

| module | responsibility | public signatures |
|---|---|---|
| `src/keyStore.ts` | browser key storage | `createKeyStore({session, local})` with `get/set/forget/remember/remembered` |
| `src/provider.ts` | provider HTTP adapters | `createProvider(kind, {fetch, baseUrl, apiKey, model}).chat(messages, tools)` |
| `src/graphTools.ts` | read-only graph tools | `graphTools(graph, sourceCache)` and `executeTool` |
| `src/validatePath.ts` | drop unknown or unevidenced edges | `validatePath(graph, edgeIds)` |
| `src/runTrace.ts` | tool-calling loop | `runTrace({provider, tools, graph, question, maxTurns, signal})` |
| `src/sceneFile.ts` | `.excalidraw` export and import | `exportScene(scene)`, `importScene(json)` |
| `src/scoreTrace.ts` | eval scorer | `scoreTrace(predicted, expected)` |
| `src/SettingsPanel.tsx` | provider, model, key, forget | `SettingsPanel` |
| `src/TracePanel.tsx` | ask, cancel, path, unverified | `TracePanel` |
| `src/canvasApi.ts` | lazy Excalidraw entry | re-exports `Excalidraw` and `convertToExcalidrawElements` |
| `scripts/traceEvalLib.ts` | 20-question harness | `runEval`, `mockProviderFor` |
| `scripts/trace-eval.ts` | CLI | `--mock` or env provider settings |

C2 modules stay: loader, cache, layout, scene, inspector.

## Trace a flow

```mermaid
sequenceDiagram
  participant User
  participant Page
  participant Store
  participant Loop
  participant Provider
  participant Tools
  participant Canvas
  User->>Page: save key and ask a question
  Page->>Store: get key from session or local storage
  Page->>Loop: runTrace
  Loop->>Provider: chat with read-only tools
  Provider-->>Loop: tool calls or final JSON path
  Loop->>Tools: find_nodes, neighbors, get_evidence, read_span, find_paths
  Loop->>Loop: validatePath drops unknown edge ids
  Loop-->>Page: verifiedPath and unverified hops
  Page->>Canvas: animate verified hops every 250 ms
```

## Export and reopen

```mermaid
sequenceDiagram
  participant User
  participant Page
  participant File
  User->>Page: Export
  Page->>File: download arch-canvas.excalidraw
  User->>Page: Open the file
  Page->>Page: importScene restores elements and graph
  Page->>Page: inspector maps customData.archId
```

## Trace state machine

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> running: Trace with a key or Ollama
  idle --> error: Trace with no key
  running --> done: verified path returned
  running --> error: 401, 429, network, malformed tool, turn cap
  running --> cancelled: Cancel
  done --> running: Trace again
  error --> running: Trace again
  cancelled --> running: Trace again
```

## Retry and cancel rules

- Trace does not retry a provider error. The page shows the typed message.
- Cancel aborts the `AbortSignal`. The loop returns `cancelled` if the signal is aborted before or after a turn.
- Turn cap is 8. `read_span` returns at most 40 lines and 4000 characters. `find_paths` caps `maxHops` at 8.
- Missing key for OpenRouter, OpenAI, or Anthropic stops before any provider request.
- Ollama needs no key. The default base URL is `http://localhost:11434`.

## Key storage

| key | store | meaning |
|---|---|---|
| `arch-canvas:apiKey` | session by default, local if remember is on | visitor provider key |
| `arch-canvas:remember` | session and local | `1` when remember is on |
| `arch-canvas:provider` | session | selected provider |
| `arch-canvas:model` | session | model id |
| `arch-canvas:ollamaBase` | session | Ollama base URL |

Forget key removes the key and remember flag from both stores.

## Testing per module

- key store: `tests/unit/keyStore.test.ts`
- providers: `tests/unit/provider.test.ts`
- graph tools: `tests/unit/graphTools.test.ts`
- path filter: `tests/unit/validatePath.test.ts`
- trace loop: `tests/unit/runTrace.test.ts`
- export: `tests/unit/sceneFile.test.ts`
- eval: `tests/integration/traceEval.test.ts`
- page: `e2e/c3.spec.ts`, `e2e/c3-errors.spec.ts`
