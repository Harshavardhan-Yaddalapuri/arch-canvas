# 02: Extract FileFacts from TS/JS and Python

**What to build:** Given one source file, the extractor returns FileFacts with a Span on every import, definition, route, store, external, and queue fact.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Unit tests cover Express, Fastify, Hono, Next app and pages router, fetch/axios, pg/Prisma/Drizzle/Mongoose, BullMQ/SQS
- [ ] Unit tests cover FastAPI, Flask, Django, SQLAlchemy, requests/httpx, Celery/RQ
- [ ] Each test asserts exact spans
