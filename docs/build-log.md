# C3.2 build log

## Measurements

- Default `pnpm build` `dist/` 8961805 bytes on 2026-12-19.
- `NODE_ENV=test pnpm build` `dist/` 9156245 bytes on 2026-12-19.
- Lighthouse 12.8.2 mobile against `vite preview` `http://127.0.0.1:4173` on 2026-12-19: performance 89, 89, 99, 90, 90, 99. Accessibility 100. Best practices 100.
- Preview `read_span` sample for `backend/app/api/routes/login.py` starts with `from datetime import timedelta`.
- Bundled fastapi re-derive status on preview: `match`.
- Mock trace eval: 20/20 exact. Real model accuracy was not measured.

# C3 build log

## Skill install

- `npx -y skills@latest add backnotprop/pstack -a cursor --skill '*' -y` installed 60 skills into `.agents/skills/`.
- `npx -y skills@latest add mattpocock/skills -a cursor --skill codebase-design --skill code-review --skill diagnosing-bugs --skill to-tickets --skill prototype -y` installed those 5 skills.
- `.agents/` and `skills-lock.json` are gitignored.

## Context7

Context7 returned "Monthly quota exceeded". Provider request shapes were read from the OpenAI, Anthropic, and OpenRouter docs.

## Measurements

- `pnpm metrics` overall precision 1, recall 1, citation 1, determinism true.
- Bundled first diagram on preview: 910 ms on 2026-12-19.
- Cold `fastify/fastify`: 441 ms, 71 files, SHA `af612e69ae7fcd8bdc797e53922dc11f9066e663`, 2026-12-19.
- Cold `Automattic/mongoose`: 1000 ms, 323 files, SHA `d98b403645b17ac98efaf4d7f1ba39a60655a3c8`, 2026-12-19.
- `dist/` 8958379 bytes.
- Lighthouse 12.8.2 mobile against `vite preview` `http://127.0.0.1:4173` on 2026-12-19: performance 88, accessibility 100, best practices 100.
- Ollama mock fetch from preview origin `http://127.0.0.1:4173` to `http://localhost:11434` returned HTTP 200. The same fetch from `https://127.0.0.1:4174` also returned HTTP 200.
- `pnpm audit --prod --audit-level high` exited 0 with 1 low finding.
- Mock trace eval: 20/20. Real model accuracy was not measured.

# C2.2 build log

Round-2 reviewer tests were ported from `verify-c2-r2` unchanged.

# C2.1 build log

## Reviewer test change

`tests/unit/verify-c2-defects.test.ts` waited 250 ms for a hung GitHub request to reject. The loader timeout is 15 s, so that wait cannot observe the timeout. The wait is 16 s and the test timeout is 20 s. The assertion that the load rejects is unchanged.

## Cold ~300-file timing

One cold loader run of `Automattic/mongoose` on 2026-12-19:

- SHA `d98b403645b17ac98efaf4d7f1ba39a60655a3c8`
- kept files: 323
- trimmed files: 0
- cold total: 22.349 s
- date: 2026-12-19

The spec target is 15 s. This run missed it. A later vuejs/core profile showed 2 GitHub calls and one jsDelivr request per kept file, with 0 raw fallbacks. The limiter is those CDN fetches at concurrency 8. CI does not call GitHub.

# C2 build log

## Skill install

- `npx -y skills@latest add backnotprop/pstack -a cursor --skill '*' -y` installed 60 skills into `.agents/skills/`.
- `npx -y skills@latest add mattpocock/skills -a cursor --skill codebase-design --skill code-review --skill diagnosing-bugs --skill to-tickets --skill prototype -y` installed those 5 skills.
- `.agents/` and `skills-lock.json` are gitignored.

## Context7

Context7 returned "Monthly quota exceeded" on resolve-library-id. elkjs and GitHub tree API details were read from the elkjs README, GitHub REST docs, and installed package files.

## Caps

- per file: 1,000,000 bytes
- per repo: 12,000,000 source bytes or 800 kept files
- fetch concurrency: 8
- IndexedDB budget: 50,000,000 bytes

## Cold mid-size timing

Manual live load of `fastify/fastify` on 2026-12-19:

- SHA `af612e69ae7fcd8bdc797e53922dc11f9066e663`
- kept files: 71
- cold total: 6.223 s (fetch 6.004 s, parse 0.215 s)
- date: 2026-12-19

The shared collector keeps 71 files from that tree. CI does not call GitHub.

## Dist

`pnpm build` produced `dist/` at 8932000 bytes on this machine after prune.

## Audit

`pnpm audit --prod --audit-level high` exited 0 and reported 1 low finding.
