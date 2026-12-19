# 12: Save a provider key in the browser and lock the page with CSP

**What to build:** The visitor opens settings, picks a provider, enters a model id and key, and can remember or forget the key. The page ships a strict CSP. Keys stay out of the URL.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Default storage is session only
- [ ] Remember writes local storage
- [ ] Forget clears both
- [ ] CSP meta tag is present and names the allowed connect hosts
- [ ] Settings panel explains OLLAMA_ORIGINS
