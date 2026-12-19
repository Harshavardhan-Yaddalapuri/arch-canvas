# 01: Scaffold, CI, and empty canvas shell

**What to build:** A visitor can open the static site and see the Excalidraw canvas, the bundled-repo picker, and the URL bar that says public URLs arrive in C2. CI runs lint, typecheck, and the empty test harness.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] `pnpm i && pnpm dev` serves the app
- [ ] `pnpm build` writes `dist/`
- [ ] GitHub Actions runs install, lint, typecheck
