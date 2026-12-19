# 05: Bundle four pinned repos and score labels

**What to build:** `pnpm bundle` writes trimmed source and graph JSON for the four pinned repos. `pnpm metrics` writes precision, recall, citation validity, and determinism.

**Blocked by:** 03, 04

**Status:** ready-for-agent

- [ ] `bundled/manifest.json` records SHA and license
- [ ] Labels exist for each repo with at least 40 edges
- [ ] Citation validity 100% or CI fails
