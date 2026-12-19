# 06: Draw the bundled map and inspect a node

**What to build:** The page opens on the FastAPI template map. Switching bundled repos redraws in <= 3 s. Clicking a node lists evidence links at the pinned SHA.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] graphToScene maps every node and edge to elements with customData ids
- [ ] Playwright: FastAPI map has >0 nodes, no GitHub/jsDelivr calls, store click shows SHA links, no console errors
