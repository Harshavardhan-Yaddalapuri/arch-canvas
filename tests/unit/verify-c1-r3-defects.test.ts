import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { citationSpanValid } from "../../src/citation.ts";
import { extract } from "../../src/extract.ts";
import { setParseHandle } from "../../src/extract/run.ts";
import { initParser } from "../../src/parser.ts";
import type { Graph, RepoLabels } from "../../src/types.ts";

beforeAll(async () => {
  const handle = await initParser(join(process.cwd(), "public/wasm"));
  setParseHandle(handle);
});

describe("verify-c1-r3 defects", () => {
  it("rejects a citation whose start line contains the token but is not the cited fact", () => {
    const path = "backend/app/api/routes/items.py";
    const lines = readFileSync(join(process.cwd(), "bundled/fastapi/src", path), "utf8").split(/\n/);
    expect(lines[9]).toContain('prefix="/items"');
    expect(lines[12]).toContain('@router.get("/", response_model=ItemsPublic)');
    expect(
      citationSpanValid(
        { path, startLine: 10, endLine: 10, token: "/items" },
        lines,
        "handles",
      ),
    ).toBe(false);
  });

  it("rejects token get when it is only the method name in app.get", () => {
    expect(
      citationSpanValid(
        { path: "a.ts", startLine: 1, endLine: 1, token: "get" },
        ["app.get('/health')"],
        "handles",
      ),
    ).toBe(false);
  });

  it("does not emit routes from a syntax-error file whose delimiters stay balanced", () => {
    const facts = extract("ts", "broken-balanced.ts", "const x = ;\napp.get('/still-here', () => {});\n");
    expect(facts.error).toBe("syntax error");
    expect(facts.routes).toEqual([]);
  });

  it("records axios call-form requests as externals", () => {
    const facts = extract(
      "ts",
      "client.ts",
      "await axios({ url: 'https://api.example.com/y' });\n",
    );
    expect(facts.externals.map((item) => item.host)).toContain("api.example.com");
  });

  it("records the FastAPI generated client HTTP calls on the bundled map", () => {
    const graph = JSON.parse(
      readFileSync(join(process.cwd(), "bundled/fastapi/graph.json"), "utf8"),
    ) as Graph;
    expect(graph.edges.some((edge) => edge.kind === "calls")).toBe(true);
  });

  it("does not keep a FastAPI negative that contradicts a labeled hooks-to-src import", () => {
    const labels = JSON.parse(
      readFileSync(join(process.cwd(), "labels/fastapi.json"), "utf8"),
    ) as RepoLabels & { negatives?: string[] };
    const hasEdge = labels.edges.some(
      (edge) =>
        edge.from === "module:frontend/src/hooks" &&
        edge.to === "module:frontend/src" &&
        edge.kind === "imports",
    );
    const negativeDeniesEdge = labels.negatives?.some((note) =>
      note.includes("same module as frontend/src, so no module edge"),
    );
    expect(hasEdge).toBe(true);
    expect(negativeDeniesEdge).toBe(false);
  });

  it("fails metrics when precision is below 0.90 or recall is below 0.80", () => {
    const metrics = readFileSync(join(process.cwd(), "scripts/metrics.ts"), "utf8");
    expect(metrics).toMatch(/precision\s*<\s*0\.9/);
    expect(metrics).toMatch(/recall\s*<\s*0\.8/);
  });
});
