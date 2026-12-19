# Data formats

arch-canvas has no database. Bundled files and in-memory objects use the shapes below.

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
```

## Span

| field | type | meaning |
|---|---|---|
| path | string | repo-relative posix path |
| startLine | number | 1-based start line |
| endLine | number | 1-based end line |

## Evidence

Span plus `token: string`. Citation checks that the cited lines contain `token`.

## FileFacts

| field | type |
|---|---|
| path | string |
| lang | `ts` \| `tsx` \| `js` \| `python` |
| imports | `{ specifier, span, token }[]` |
| definitions | `{ name, kind, span, token }[]` |
| routes | `{ method, path, framework, span, token }[]` |
| stores | `{ name, kind, access, span, token }[]` |
| externals | `{ host, client, span, token }[]` |
| queues | `{ name, kind, role, span, token }[]` |
| error | optional string |

## Graph

| field | type |
|---|---|
| meta | `{ owner, repo, sha }` |
| nodes | GraphNode[] sorted by id |
| edges | GraphEdge[] sorted by id |
| errors | `{ path, message }[]` |

### Node

| field | type |
|---|---|
| id | string |
| kind | `module` \| `route` \| `store` \| `external` \| `queue` \| `package` |
| label | string |
| files | string[] |
| evidence | Evidence[] |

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

## Manifest

`bundled/manifest.json` lists `{ id, owner, repo, sha, license, licenseNotice }` for each bundled repo.

## Labels

`labels/<repo>.json` lists `{ repo, sha, modules, edges }` where each edge is `{ from, to, kind, note }`.

## Metrics

`metrics/latest.json` stores per-repo and overall precision, recall, citation validity, and determinism.
