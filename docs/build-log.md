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
