# 09: Cache a loaded repo so the second open makes 0 network calls

**What to build:** A loaded `owner/repo@sha` is stored in IndexedDB. Reopening it skips the network. LRU eviction and clear-cache work.

**Blocked by:** 08

**Status:** ready-for-agent

- [ ] Second open of the same SHA makes 0 network calls
- [ ] LRU eviction drops the oldest snapshot when the byte budget is exceeded
