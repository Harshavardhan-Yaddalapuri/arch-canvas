# 11: Paste a URL, watch progress, inspect SHA-pinned evidence

**What to build:** The URL bar loads a mocked public repo, shows fetch and parse progress, draws the map, and the inspector links to the resolved SHA. Bundled repos still make 0 GitHub calls.

**Blocked by:** 08, 09, 10

**Status:** ready-for-agent

- [ ] Playwright: paste URL, map renders, second open hits cache, 404 and rate-limit messages, collapse/expand, inspector SHA, no console errors
- [ ] Bundled repos still make 0 GitHub/jsDelivr/raw requests
