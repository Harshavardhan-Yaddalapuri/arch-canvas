# 07: Parse a pasted GitHub URL and keep the same source files as the bundle

**What to build:** A visitor paste becomes `{owner, repo, ref?}`. The loader and the bundle script keep the same TS/JS/Python files.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `parseRepoUrl` accepts `owner/repo`, GitHub HTTPS URLs, and `/tree/<ref>`
- [ ] Bad input returns `{error}`
- [ ] Bundle and loader share one collector function
