# 03: Build a deterministic evidence graph

**What to build:** FileFacts become a Graph with module, route, store, external, and queue nodes. Import edges lift to modules with counts. No edge is emitted without evidence. Shuffled input yields identical JSON.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Import resolution covers relative paths, index files, tsconfig paths, Python packages, and relative imports
- [ ] Determinism property test with fast-check
- [ ] No-evidence-no-edge test
