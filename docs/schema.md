# Data formats

arch-canvas has no server database. Bundled files, in-memory objects, and IndexedDB use the shapes below.

```mermaid
erDiagram
  MANIFEST ||--|{ MANIFEST_REPO : lists
  MANIFEST_REPO ||--|| GRAPH : pins
  GRAPH ||--|{ NODE : contains
  GRAPH ||--|{ EDGE : contains
  NODE ||--|{ EVIDENCE : cites
  EDGE ||--|{ EVIDENCE : cites
  EVIDENCE ||--|| SPAN : extends
  FILEFACTS ||--|{ SPAN : cites
  FILEFACTS }|--|| GRAPH : builds
  SNAPSHOT ||--|{ SOURCEFILE : stores
  SNAPSHOT ||--|| GRAPH : caches
```

## Span

| field | type | meaning |
|---|---|---|
| path | string | repo-relative posix path |
| startLine | number | 1-based start line |
| endLine | number | 1-based end line |

## Evidence

Span plus `token: string`. Citation requires `token` on `startLine` as a whole token. Spans longer than 30 lines fail for every fact kind, including modules.

## FileFacts

| field | type |
|---|---|
| path | string |
| lang | `ts` \| `tsx` \| `js` \| `python` |
| imports | `{ specifier, span, token }[]` |
| definitions | `{ name, kind, span, token }[]` |
| routes | `{ method, path, framework, span, token, prefixUnresolved?, prefixEvidence? }[]` |
| stores | `{ name, kind, access, span, token }[]` |
| externals | `{ host, client, span, token }[]` |
| queues | `{ name, kind, role, span, token }[]` |
| error | optional string |

## Graph

| field | type |
|---|---|
| meta | `{ owner, repo, sha, skipped?, nodeCap?, capped? }` |
| nodes | GraphNode[] sorted by id |
| edges | GraphEdge[] sorted by id |
| errors | `{ path, message }[]` |

### Node

| field | type |
|---|---|
| id | string |
| kind | `module` \| `route` \| `store` \| `external` \| `queue` \| `package` |
| label | string |
| groupId | optional string |
| files | string[] |
| evidence | Evidence[] |
| prefixUnresolved | optional boolean |
| prefixEvidence | optional Evidence[] |

### Edge

| field | type |
|---|---|
| id | string |
| from | node id |
| to | node id |
| kind | `imports` \| `handles` \| `reads` \| `writes` \| `calls` \| `publishes` \| `consumes` |
| weight | number |
| evidence | Evidence[] |

## Id formats

| kind | format | why stable |
|---|---|---|
| module | `module:<dir>` | directory path does not depend on parse order |
| route | `route:<METHOD> <path>` | method and path come from source text |
| store | `store:<name>` | store name comes from the detected client or table |
| external | `external:<host>` | host comes from the URL |
| queue | `queue:<name>` | queue or task name comes from source |
| package | `package:<name>` | npm or PyPI package name |
| edge | `edge:<kind>:<from>-><to>` | derived from endpoint ids and kind |
| collapsed group | `group:<first-segment>` | first path segment of a module directory |

## IndexedDB

Database `arch-canvas`, version 1.

| store | key | value | why |
|---|---|---|---|
| `snapshots` | `owner/repo@sha` | files, trimmed, graph, bytes, accessedAt, ref, and `tree`. The loader first writes blob paths from the GitHub tree. `graphFromLoaded` then replaces `tree` with the kept files | one immutable commit is the cache unit |
| `refs` | `owner/repo@ref` | sha | fallback SHA when a branch re-resolve fails offline or rate-limited |

`snapshots` has no secondary index. Eviction scans all rows and drops the lowest `accessedAt`. The byte budget is 50000000.

## Manifest

`bundled/manifest.json` lists `{ id, owner, repo, sha, license, licenseNotice }` for each bundled repo.

## Labels

`labels/<repo>.json` lists `{ repo, sha, files, modules, edges, negatives }` where each edge is `{ from, to, kind, note }`. `files` is the declared source set. See `labels/README.md`.

## Browser storage

| key | store | value |
|---|---|---|
| `arch-canvas:apiKey` | `sessionStorage` by default. `localStorage` when remember is on | provider key |
| `arch-canvas:remember` | session and local | `1` when the key is remembered |
| `arch-canvas:provider` | `sessionStorage` | `openrouter`, `openai`, `anthropic`, or `ollama` |
| `arch-canvas:model` | `sessionStorage` | model id |
| `arch-canvas:ollamaBase` | `sessionStorage` | Ollama base URL |

Keys never enter IndexedDB, URLs, or `.excalidraw` files.

## Excalidraw export

The file is Excalidraw JSON with `type: "excalidraw"`. Each generated element keeps `customData.archId`. The extra `archCanvas.graph` field restores inspector mapping on reopen.

## Trace eval

`fixtures/trace-eval.json` lists 20 `{ id, repo, question, expectedPath }` rows. `expectedPath` is a list of graph edge ids.

## Metrics

`metrics/latest.json` stores per-repo and overall precision, recall, citation validity, and determinism.
