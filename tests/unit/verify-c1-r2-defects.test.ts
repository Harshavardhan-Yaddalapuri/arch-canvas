import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { citationSpanValid } from "../../src/citation.ts";
import { extract } from "../../src/extract.ts";
import { setParseHandle } from "../../src/extract/run.ts";
import { buildGraph } from "../../src/graph.ts";
import { initParser } from "../../src/parser.ts";
import { parseFiles } from "../../src/parseFiles.ts";
import type { Graph, RepoLabels } from "../../src/types.ts";

beforeAll(async () => {
  const handle = await initParser(join(process.cwd(), "public/wasm"));
  setParseHandle(handle);
});

function edgeKey(edge: { from: string; to: string; kind: string }): string {
  return `${edge.from}|${edge.to}|${edge.kind}`;
}

function endpointInScope(id: string, scope: Set<string>): boolean {
  if (scope.has(id)) return true;
  if (id.startsWith("module:")) return false;
  if (id.startsWith("package:")) return false;
  return true;
}

describe("verify-c1-r2 defects", () => {
  it("scores at least 40 unique labeled edges inside the metrics scope for every repo", () => {
    const scored: Record<string, number> = {};
    for (const repo of ["fastapi", "hono", "fastify", "flask"] as const) {
      const labels = JSON.parse(
        readFileSync(join(process.cwd(), "labels", `${repo}.json`), "utf8"),
      ) as RepoLabels;
      const scope = new Set(labels.modules);
      const unique = new Set(
        labels.edges
          .filter((edge) => endpointInScope(edge.from, scope) && endpointInScope(edge.to, scope))
          .map(edgeKey),
      );
      scored[repo] = unique.size;
    }
    expect(scored).toEqual({ fastapi: 42, hono: 41, fastify: 40, flask: 40 });
  });

  it("rejects a 30-line citation whose token is absent from the start line", () => {
    const lines = [
      "import x from './a'",
      ...Array.from({ length: 28 }, (_, i) => `// pad ${i}`),
      "app.get('/health')",
    ];
    expect(
      citationSpanValid(
        { path: "a.ts", startLine: 1, endLine: 30, token: "/health" },
        lines,
        "handles",
      ),
    ).toBe(false);
  });

  it("rejects a citation token that is only a substring of another identifier", () => {
    expect(
      citationSpanValid(
        { path: "a.ts", startLine: 1, endLine: 1, token: "get" },
        ["const target = 1"],
        "handles",
      ),
    ).toBe(false);
  });

  it("parses Hono context.ts and types.ts without a syntax error", () => {
    for (const path of ["src/context.ts", "src/types.ts", "src/helper/factory/index.ts"]) {
      const source = readFileSync(join(process.cwd(), "bundled/hono/src", path), "utf8");
      const facts = extract("ts", path, source);
      expect(facts.error, path).toBeUndefined();
    }
  });

  it("does not treat Map.get or axios.get as HTTP routes", () => {
    const mapFacts = extract("js", "map.js", `const m = new Map();\nm.get("/health");\n`);
    const axiosFacts = extract("js", "client.js", `axios.get("/internal");\n`);
    expect(mapFacts.routes).toEqual([]);
    expect(axiosFacts.routes).toEqual([]);
  });

  it("does not resolve a Flask example import of the flask package to the local src/flask module", () => {
    const graph = JSON.parse(
      readFileSync(join(process.cwd(), "bundled/flask/graph.json"), "utf8"),
    ) as Graph;
    expect(
      graph.edges.some(
        (edge) =>
          edge.from === "module:examples/tutorial/flaskr" &&
          edge.to === "module:src/flask" &&
          edge.kind === "imports",
      ),
    ).toBe(false);
  });

  it("records FastAPI /api/v1 prefixes or keeps prefixUnresolved on graph routes", async () => {
    const files = [
      {
        path: "backend/app/main.py",
        source: readFileSync(
          join(process.cwd(), "bundled/fastapi/src/backend/app/main.py"),
          "utf8",
        ),
      },
      {
        path: "backend/app/api/routes/items.py",
        source: readFileSync(
          join(process.cwd(), "bundled/fastapi/src/backend/app/api/routes/items.py"),
          "utf8",
        ),
      },
    ];
    const facts = await parseFiles(files, join(process.cwd(), "public/wasm"));
    const graph = buildGraph(facts, {
      owner: "fastapi",
      repo: "full-stack-fastapi-template",
      sha: "x",
    });
    const ids = graph.nodes.filter((node) => node.kind === "route").map((node) => node.id);
    const serialized = JSON.stringify(graph);
    expect(
      ids.some((id) => id.includes("/api/v1/items")) || serialized.includes("prefixUnresolved"),
    ).toBe(true);
  });

  it("starts a parser worker that actually receives a parse request on first paint or documents re-derive as the only parse path", () => {
    const app = readFileSync(join(process.cwd(), "src/App.tsx"), "utf8");
    expect(app).toMatch(/parseInWorker|rederiveBundledGraph/);
    expect(app).not.toMatch(
      /const worker = new Worker\(new URL\("\.\/worker\/parser\.worker\.ts"/,
    );
  });
});
