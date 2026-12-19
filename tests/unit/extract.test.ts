import { beforeAll, describe, expect, it } from "vitest";
import { extract } from "../../src/extract.ts";
import { initParser } from "../../src/parser.ts";
import { setParseHandle } from "../../src/extract/run.ts";
import { join } from "node:path";

beforeAll(async () => {
  const handle = await initParser(join(process.cwd(), "public/wasm"));
  setParseHandle(handle);
});

describe("extract TS/JS", () => {
  it("records an ES import span", () => {
    const source = `import express from "express";\n`;
    const facts = extract("js", "server.js", source);
    expect(facts.imports).toEqual([
      {
        specifier: "express",
        token: "express",
        span: { path: "server.js", startLine: 1, endLine: 1 },
      },
    ]);
  });

  it("records a CommonJS require span", () => {
    const source = `const fp = require("fastify-plugin");\n`;
    const facts = extract("js", "lib/plugin.js", source);
    expect(facts.imports[0]).toMatchObject({
      specifier: "fastify-plugin",
      span: { path: "lib/plugin.js", startLine: 1, endLine: 1 },
    });
  });

  it("records an Express route", () => {
    const source = `app.get("/health", handler);\n`;
    const facts = extract("js", "app.js", source);
    expect(facts.routes).toEqual([
      {
        method: "GET",
        path: "/health",
        framework: "express",
        token: "/health",
        span: { path: "app.js", startLine: 1, endLine: 1 },
      },
    ]);
  });

  it("records a Fastify route", () => {
    const source = `fastify.post("/items", opts, handler);\n`;
    const facts = extract("js", "routes.js", source);
    expect(facts.routes[0]).toMatchObject({
      method: "POST",
      path: "/items",
      framework: "fastify",
      span: { path: "routes.js", startLine: 1, endLine: 1 },
    });
  });

  it("records a Hono route", () => {
    const source = `import { Hono } from "hono";\napp.get("/hello", (c) => c.text("ok"));\n`;
    const facts = extract("ts", "src/index.ts", source);
    expect(facts.routes[0]).toMatchObject({
      method: "GET",
      path: "/hello",
      framework: "hono",
    });
  });

  it("records a Next app router method export", () => {
    const source = `export async function GET() {\n  return Response.json({ ok: true });\n}\n`;
    const facts = extract("ts", "app/api/health/route.ts", source);
    expect(facts.routes[0]).toMatchObject({
      method: "GET",
      path: "/api/health",
      framework: "next-app",
      span: { path: "app/api/health/route.ts", startLine: 1, endLine: 3 },
    });
  });

  it("records a Next pages router default export", () => {
    const source = `export default function handler(req, res) {\n  res.end("ok");\n}\n`;
    const facts = extract("js", "pages/api/hello.js", source);
    expect(facts.routes[0]).toMatchObject({
      method: "ALL",
      path: "/api/hello",
      framework: "next-pages",
    });
  });

  it("records fetch and axios externals", () => {
    const source = `await fetch("https://api.stripe.com/v1/charges");\naxios.get("https://hooks.slack.com/x");\n`;
    const facts = extract("ts", "pay.ts", source);
    expect(facts.externals.map((e) => e.host).sort()).toEqual(["api.stripe.com", "hooks.slack.com"]);
    expect(facts.externals[0]?.span.startLine).toBe(1);
  });

  it("records pg, Prisma, Drizzle, and Mongoose stores", () => {
    const source = [
      `import { Pool } from "pg";`,
      `import { PrismaClient } from "@prisma/client";`,
      `import { drizzle } from "drizzle-orm";`,
      `import mongoose from "mongoose";`,
      `const pool = new Pool();`,
      ``,
    ].join("\n");
    const facts = extract("ts", "db.ts", source);
    const names = [...new Set(facts.stores.map((s) => s.name))].sort();
    expect(names).toEqual(["drizzle", "mongoose", "pg", "prisma"]);
  });

  it("records BullMQ and SQS queues", () => {
    const source = [
      `import { Queue } from "bullmq";`,
      `import { SQSClient } from "@aws-sdk/client-sqs";`,
      `const q = new Queue("jobs");`,
      ``,
    ].join("\n");
    const facts = extract("ts", "queue.ts", source);
    expect(facts.queues.map((q) => q.name).sort()).toEqual(["jobs", "sqs"]);
  });
});

describe("extract Python", () => {
  it("records imports and relative imports", () => {
    const source = `from app.api.main import api_router\nfrom . import db\n`;
    const facts = extract("python", "backend/app/main.py", source);
    expect(facts.imports.map((i) => i.specifier)).toEqual(["app.api.main", "."]);
    expect(facts.imports[0]?.span).toEqual({
      path: "backend/app/main.py",
      startLine: 1,
      endLine: 1,
    });
  });

  it("records FastAPI routes", () => {
    const source = `@router.get("/items")\ndef read_items():\n    return []\n`;
    const facts = extract("python", "items.py", source);
    expect(facts.routes[0]).toMatchObject({
      method: "GET",
      path: "/items",
      framework: "fastapi",
      span: { path: "items.py", startLine: 1, endLine: 1 },
    });
  });

  it("records Flask routes", () => {
    const source = `@app.route("/hello")\ndef hello():\n    return "hi"\n`;
    const facts = extract("python", "app.py", source);
    expect(facts.routes[0]).toMatchObject({
      method: "GET",
      path: "/hello",
      framework: "flask",
    });
  });

  it("records Django path routes", () => {
    const source = `urlpatterns = [\n    path("admin/", admin.site.urls),\n]\n`;
    const facts = extract("python", "urls.py", source);
    expect(facts.routes[0]).toMatchObject({
      path: "admin/",
      framework: "django",
      span: { path: "urls.py", startLine: 2, endLine: 2 },
    });
  });

  it("records SQLAlchemy models and table names", () => {
    const source = `class User(Base):\n    __tablename__ = "users"\n`;
    const facts = extract("python", "models.py", source);
    expect(facts.stores[0]).toMatchObject({
      name: "users",
      kind: "sqlalchemy",
      span: { path: "models.py", startLine: 2, endLine: 2 },
    });
  });

  it("records SQLModel table classes", () => {
    const source = `class User(UserBase, table=True):\n    id: int\n`;
    const facts = extract("python", "models.py", source);
    expect(facts.stores[0]).toMatchObject({
      name: "User",
      kind: "sqlalchemy",
    });
  });

  it("records requests and httpx externals", () => {
    const source = `requests.get("https://api.github.com/repos")\nhttpx.post("https://example.com/hook")\n`;
    const facts = extract("python", "client.py", source);
    expect(facts.externals.map((e) => e.host).sort()).toEqual(["api.github.com", "example.com"]);
  });

  it("records Celery and RQ tasks", () => {
    const source = `@celery.task\ndef add(x, y):\n    return x + y\n\n@job\ndef work():\n    return 1\n`;
    const facts = extract("python", "tasks.py", source);
    expect(facts.queues.map((q) => q.name).sort()).toEqual(["add", "work"]);
  });
});
