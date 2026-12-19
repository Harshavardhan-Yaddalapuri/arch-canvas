import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { buildGraph } from "../../src/graph.ts";
import { stableStringify } from "../../src/stable.ts";
import type { FileFacts } from "../../src/types.ts";

function file(partial: Partial<FileFacts> & { path: string }): FileFacts {
  return {
    lang: partial.path.endsWith(".py") ? "python" : "ts",
    imports: [],
    definitions: [],
    routes: [],
    stores: [],
    externals: [],
    queues: [],
    ...partial,
  };
}

const meta = { owner: "acme", repo: "demo", sha: "abc123" };

describe("buildGraph", () => {
  it("resolves a relative import and lifts it to a module edge", () => {
    const files = [
      file({
        path: "web/a.ts",
        imports: [{ specifier: "../api/b", token: "../api/b", span: { path: "web/a.ts", startLine: 1, endLine: 1 } }],
      }),
      file({ path: "api/b.ts" }),
    ];
    const graph = buildGraph(files, meta);
    const edge = graph.edges.find((e) => e.kind === "imports");
    expect(edge).toMatchObject({
      from: "module:web",
      to: "module:api",
      weight: 1,
    });
  });

  it("resolves an index file", () => {
    const files = [
      file({
        path: "src/app.ts",
        imports: [{ specifier: "./lib", token: "./lib", span: { path: "src/app.ts", startLine: 1, endLine: 1 } }],
      }),
      file({ path: "src/lib/index.ts" }),
    ];
    const graph = buildGraph(files, meta);
    expect(graph.edges.some((e) => e.from === "module:src" && e.to === "module:src/lib")).toBe(true);
  });

  it("resolves tsconfig paths", () => {
    const files = [
      file({
        path: "src/app.ts",
        imports: [{ specifier: "@lib/util", token: "@lib/util", span: { path: "src/app.ts", startLine: 1, endLine: 1 } }],
      }),
      file({ path: "src/lib/util.ts" }),
    ];
    const graph = buildGraph(files, meta, {
      compilerOptions: { baseUrl: ".", paths: { "@lib/*": ["src/lib/*"] } },
    });
    expect(graph.edges.some((e) => e.kind === "imports" && e.to === "module:src/lib")).toBe(true);
  });

  it("resolves Python packages and relative imports", () => {
    const files = [
      file({
        path: "app/main.py",
        imports: [
          { specifier: "pkg.util", token: "pkg.util", span: { path: "app/main.py", startLine: 1, endLine: 1 } },
          { specifier: ".helpers", token: ".helpers", span: { path: "app/main.py", startLine: 2, endLine: 2 } },
        ],
      }),
      file({ path: "pkg/util.py" }),
      file({ path: "app/helpers.py" }),
    ];
    const graph = buildGraph(files, meta);
    expect(graph.edges.some((e) => e.kind === "imports")).toBe(true);
  });

  it("counts lifted imports", () => {
    const files = [
      file({
        path: "web/a.ts",
        imports: [
          { specifier: "../api/x", token: "../api/x", span: { path: "web/a.ts", startLine: 1, endLine: 1 } },
          { specifier: "../api/y", token: "../api/y", span: { path: "web/a.ts", startLine: 2, endLine: 2 } },
        ],
      }),
      file({ path: "api/x.ts" }),
      file({ path: "api/y.ts" }),
    ];
    const graph = buildGraph(files, meta);
    const edge = graph.edges.find((e) => e.from === "module:web" && e.to === "module:api");
    expect(edge?.weight).toBe(2);
    expect(edge?.evidence).toHaveLength(2);
  });

  it("does not emit an edge without evidence", () => {
    const files = [file({ path: "src/a.ts" }), file({ path: "src/b.ts" })];
    const graph = buildGraph(files, meta);
    expect(graph.edges).toEqual([]);
    for (const edge of graph.edges) {
      expect(edge.evidence.length).toBeGreaterThan(0);
    }
  });

  it("adds route, store, external, and queue nodes with evidence", () => {
    const files = [
      file({
        path: "svc/app.ts",
        routes: [
          {
            method: "GET",
            path: "/health",
            framework: "express",
            token: "/health",
            span: { path: "svc/app.ts", startLine: 3, endLine: 3 },
          },
        ],
        stores: [
          {
            name: "pg",
            kind: "pg",
            access: "write",
            token: "pg",
            span: { path: "svc/app.ts", startLine: 1, endLine: 1 },
          },
        ],
        externals: [
          {
            host: "api.stripe.com",
            client: "fetch",
            token: "api.stripe.com",
            span: { path: "svc/app.ts", startLine: 4, endLine: 4 },
          },
        ],
        queues: [
          {
            name: "jobs",
            kind: "bullmq",
            role: "publish",
            token: "jobs",
            span: { path: "svc/app.ts", startLine: 5, endLine: 5 },
          },
        ],
      }),
    ];
    const graph = buildGraph(files, meta);
    expect(graph.nodes.map((n) => n.id).sort()).toEqual([
      "external:api.stripe.com",
      "module:svc",
      "queue:jobs",
      "route:GET /health",
      "store:pg",
    ]);
    for (const node of graph.nodes) {
      expect(node.evidence.length).toBeGreaterThan(0);
    }
    for (const edge of graph.edges) {
      expect(edge.evidence.length).toBeGreaterThan(0);
    }
  });

  it("is deterministic under shuffled input", () => {
    const files = [
      file({
        path: "b/mod.ts",
        imports: [{ specifier: "../a/x", token: "../a/x", span: { path: "b/mod.ts", startLine: 1, endLine: 1 } }],
      }),
      file({ path: "a/x.ts" }),
      file({
        path: "a/y.ts",
        stores: [
          {
            name: "pg",
            kind: "pg",
            access: "read",
            token: "pg",
            span: { path: "a/y.ts", startLine: 2, endLine: 2 },
          },
        ],
      }),
    ];
    const baseline = stableStringify(buildGraph(files, meta));
    fc.assert(
      fc.property(fc.shuffledSubarray(files, { minLength: files.length }), (shuffled) => {
        expect(stableStringify(buildGraph(shuffled, meta))).toBe(baseline);
      }),
      { numRuns: 25 },
    );
  });
});
