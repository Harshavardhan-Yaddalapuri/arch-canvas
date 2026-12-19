# 08: Load a public repo from recorded GitHub and CDN responses

**What to build:** Pasting a public repo fetches at most 2 GitHub API calls, then file bytes by SHA. Failures are typed.

**Blocked by:** 07

**Status:** ready-for-agent

- [ ] Happy path uses <= 2 `api.github.com` calls
- [ ] Truncated tree, 404, rate-limit 403, jsDelivr fallback, and oversized file skip each have a recorded test
