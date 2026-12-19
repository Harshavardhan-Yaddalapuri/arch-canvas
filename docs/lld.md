# arch-canvas C2 low-level design

This document matches the C2.2 code.

## Modules

| module | responsibility | public signatures |
|---|---|---|
| `src/parseRepoUrl.ts` | parse a pasted GitHub URL | `parseRepoUrl(input): {owner, repo, ref?} \| {error}` |
| `src/collect.ts` | shared source collector rules and caps | `skipDirName`, `keepCollectedFile`, `MAX_FILE_BYTES` 1000000, `MAX_REPO_BYTES` 12000000, `MAX_SOURCE_FILES` 800, `FETCH_CONCURRENCY` 8 |
| `src/loader.ts` | resolve, list, fetch | `createLoader({fetch, cache, now}).load(owner, repo, ref?, onProgress)` |
| `src/cache.ts` | IndexedDB snapshots | `createRepoCache(idb).get/put/evict/clear/getRef` |
| `src/loadRemote.ts` | parse a loaded repo and store the graph | `graphFromLoaded(loaded, cache, onProgress)` |
| `src/layout.ts` | ELK layered layout | `layoutGraph(graph, collapsed): Promise<Layout>`, `groupIds(graph)` |
| `src/scene.ts` | Excalidraw elements | `graphToScene(graph, layout, previous?)` |
| `src/App.tsx` | URL bar, progress, collapse, inspector | `App` |
| `scripts/bundle-lib.ts` | disk collector | `collectSources` uses `skipDirName` and `keepCollectedFile` |

C1 modules stay: parser worker, extractors, `buildGraph`, bundled loader, citation URLs.

## Paste URL to map

```mermaid
sequenceDiagram
  participant User
  participant Page
  participant Loader
  participant GitHub
  participant CDN
  participant Worker
  participant ELK
  User->>Page: paste URL and Load
  Page->>Loader: parseRepoUrl then load
  Loader->>GitHub: GET commits/ref
  Loader->>GitHub: GET git/trees/sha?recursive=1
  Loader->>CDN: GET files by SHA, concurrency 8
  Loader-->>Page: files and trimmed list
  Page->>Worker: parse files
  Worker-->>Page: FileFacts
  Page->>Page: buildGraph
  Page->>ELK: layoutGraph(graph, collapsed groups)
  ELK-->>Page: Layout
  Page->>Page: graphToScene and draw
```

## Cached reopen

```mermaid
sequenceDiagram
  participant User
  participant Page
  participant Cache
  User->>Page: paste the same branch URL
  Page->>Loader: re-resolve the branch SHA
  Loader->>Cache: get owner/repo@sha
  Cache-->>Page: files, trimmed list, and graph
  Page->>Page: layout and draw
```

A branch reopen makes 1 GitHub commits call. A SHA reopen makes 0 GitHub calls. A snapshot hit fetches 0 files.

## Expand group

```mermaid
sequenceDiagram
  participant User
  participant Page
  participant ELK
  User->>Page: Expand src
  Page->>Page: drop src from collapsed set
  Page->>ELK: layoutGraph(graph, collapsed)
  ELK-->>Page: Layout with module nodes
  Page->>Page: graphToScene keeps previous x,y for ids that still exist
```

## Load status state machine

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> loading: open bundled or paste URL
  loading --> ready: graph drawn
  loading --> error: typed loader error or parse failure
  ready --> loading: switch repo or paste URL
  error --> loading: switch repo or paste URL
```

Progress text uses `resolve`, `tree`, `fetch`, and `parse` with `done/total`.

## Retry and fallback

- jsDelivr non-OK, throw, or timeout: fetch that file from `raw.githubusercontent.com/{owner}/{repo}/{sha}/{path}`
- raw failure: `LoaderError` kind `network`
- GitHub 404: kind `missing`
- GitHub 403 or 429: kind `rateLimited`, `resetAt` from `x-ratelimit-reset` when present
- GitHub 409: kind `empty`
- fetch timeout: kind `timeout`, except a jsDelivr timeout falls back to raw
- user abort: kind `aborted`
- tree `truncated: true`: kind `truncated`
- kept files over 800 or kept UTF-8 bytes over 12000000: kind `oversized`. When the tree omits size, the cap is checked on fetched bytes and fetching stops once the cap is crossed
- branch re-resolve fails offline or rate-limited: draw the cached SHA and show `may be stale`
- IndexedDB put failure: draw the map and show `cache write failed`
- ELK throw: `layoutGraph` falls back to a deterministic grid and the load notice says `layout fallback`
- no automatic retry loop against GitHub

## Testing per module

- `parseRepoUrl`: `tests/unit/parseRepoUrl.test.ts`
- collector: `tests/unit/collect.test.ts`
- cache and second open: `tests/unit/cache.test.ts`
- loader recorded responses: `tests/integration/loader.test.ts`
- layout: `tests/unit/layout.test.ts`
- scene: `tests/unit/scene.test.ts`
- page: `e2e/app.spec.ts`, `e2e/load.spec.ts`
