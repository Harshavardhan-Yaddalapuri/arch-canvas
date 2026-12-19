# C1 build log

## Skill install

- `npx -y skills@latest add backnotprop/pstack -a cursor --skill '*' -y` installed 60 skills into `.agents/skills/`.
- `npx -y skills@latest add mattpocock/skills -a cursor --skill codebase-design --skill code-review --skill diagnosing-bugs --skill to-tickets --skill prototype -y` installed those 5 skills.
- `.agents/` and `skills-lock.json` are gitignored.

## Context7

Context7 returned "Monthly quota exceeded" on the first resolve-library-id calls. Library APIs were checked from package docs and installed package source instead.

## Label independence

Labels are written from the pinned source trees under `/tmp/bundled-src/` before `extract` or `buildGraph` is run on those four repos. Unit tests use small inline fixtures, not the bundled repos. After labels are committed, metrics compare graph edges to those labels. Labels are not edited to raise a score.

## Metrics after C1.2

From `metrics/latest.json` after `pnpm metrics`:

- fastapi precision 1.000 recall 1.000 citation 1.000 determinism true labeled 83 declared files 17
- hono precision 1.000 recall 1.000 citation 1.000 determinism true labeled 55 declared files 37
- fastify precision 1.000 recall 1.000 citation 1.000 determinism true labeled 51 declared files 23
- flask precision 1.000 recall 1.000 citation 1.000 determinism true labeled 71 declared files 16
- overall precision 1.000 recall 1.000 citation 1.000 determinism true

Scores use every labeled edge, including package edges. Labels were written from declared source files. They were not edited to raise a score after seeing extractor output.

## E2E switch timings

Latest Playwright run: hono 93ms, fastify 27ms, flask 751ms, fastapi 35ms. An earlier run recorded hono 43ms, fastify 115ms, flask 271ms, fastapi 653ms. Both runs stayed under 3 s.

## Pinned SHAs

- fastapi/full-stack-fastapi-template `a79cf1cd4c4b3884b24a9361844726736ae423fb` (MIT)
- honojs/hono `aa9467bcdbb4fc82e2b94c12d6d7cf2692c432d6` (MIT)
- fastify/fastify `af612e69ae7fcd8bdc797e53922dc11f9066e663` (MIT)
- pallets/flask `49943b5a94413a530761350f04e896f76e8d620e` (BSD-3-Clause)
