# Labels

Each `labels/<repo>.json` is an exhaustive hand label of one scoped subset of that repo.

## Protocol

1. Pick a labeled scope of at least 8 modules. Include route, store, external, or queue owners when the repo has them.
2. Read the pinned source under `bundled/<repo>/src`. Do not open `graph.json` or extractor output for that scope while labeling.
3. Record every module-to-module import whose both ends sit in the scope.
4. Record every route, store, external, and queue edge whose module sits in the scope.
5. Use the full mounted route path when every prefix on the way is a string literal. If a prefix is not a string literal, keep the path after the literal prefixes and note `prefixUnresolved`.
6. Give every edge a `note` with `file:line`.
7. List explicit negatives that were checked and rejected.
8. Keep `(from, to, kind)` unique. A duplicate is a metrics failure.
9. Score precision and recall only on edges whose endpoints both sit inside the labeled scope. A module endpoint is inside when its id is in `modules`. A route, store, external, or queue endpoint is inside when the edge's module endpoint is in `modules`. Package endpoints are out of scope.

Do not edit labels to raise a score after seeing extractor output for that scope.

## Citation

A span is valid when the token appears on `startLine`, or the extractor recorded a multi-line construct and the token appears inside that span. A span longer than 30 lines fails unless the fact is a definition.
