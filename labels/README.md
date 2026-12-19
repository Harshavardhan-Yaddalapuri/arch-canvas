# Labels

Each `labels/<repo>.json` is an exhaustive hand label of a declared set of source files.

## Protocol

1. List the declared files in `files`. Read those files under `bundled/<repo>/src`. Do not open `graph.json` or extractor output while labeling.
2. Record every architecture edge whose source file is in that declared set. Include module imports, package imports, routes, stores, externals, and queues.
3. Use the full mounted route path when every prefix on the way is a string literal, including a config constant whose value is a string literal.
4. Give every edge a `note` with `file:line`.
5. List explicit negatives that were checked and rejected.
6. Keep `(from, to, kind)` unique. A duplicate is a metrics failure.
7. Keep at least 40 unique edges per repo.
8. Score precision and recall against every labeled edge, package edges included. A predicted edge counts for precision when any of its evidence paths is in `files`.

Do not edit labels to raise a score after seeing extractor output.

## Citation

A span is valid when the token appears on `startLine` as a whole token. A span longer than 30 lines fails for every fact kind, including modules.
