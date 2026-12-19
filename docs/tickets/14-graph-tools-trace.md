# 14: Answer a flow question with read-only graph tools

**What to build:** The agent loop can find nodes, walk neighbors, read evidence and source spans, and search paths. The client drops unknown edge ids and keeps order.

**Blocked by:** 13

**Status:** ready-for-agent

- [ ] Each tool handles a bad id
- [ ] read_span enforces the size cap
- [ ] validatePath output is always a subset of graph edges
- [ ] Scripted provider covers happy path, hallucinated edge, unverified hop, turn cap, cancel, and malformed tool call
