# 04: Parse files in a worker with local wasm

**What to build:** The worker loads web-tree-sitter and language grammars from the static site, parses a file list, and returns FileFacts or a typed error.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Typed parse/facts/error messages
- [ ] Integration test runs worker code under Node with real grammars on a fixture dir
