import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { layoutGraph } from "../../src/layout.ts";
import { stableStringify } from "../../src/stable.ts";
import type { Graph, GraphNode } from "../../src/types.ts";

function node(id: string, kind: GraphNode["kind"], files: string[]): GraphNode {
  return {
    id,
    kind,
    label: id,
    files,
    evidence: [{ path: files[0] ?? "a.ts", startLine: 1, endLine: 1, token: "x" }],
  };
}

const graph: Graph = {
  meta: { owner: "acme", repo: "demo", sha: "abc" },
  nodes: [
    node("module:src/api", "module", ["src/api/a.ts"]),
    node("module:src/web", "module", ["src/web/b.ts"]),
    node("module:lib", "module", ["lib/c.ts"]),
    node("store:pg", "store", ["src/api/a.ts"]),
    node("route:GET /health", "route", ["src/web/b.ts"]),
  ],
  edges: [
    {
      id: "edge:imports:module:src/web->module:src/api",
      from: "module:src/web",
      to: "module:src/api",
      kind: "imports",
      weight: 1,
      evidence: [{ path: "src/web/b.ts", startLine: 1, endLine: 1, token: "api" }],
    },
    {
      id: "edge:writes:module:src/api->store:pg",
      from: "module:src/api",
      to: "store:pg",
      kind: "writes",
      weight: 1,
      evidence: [{ path: "src/api/a.ts", startLine: 2, endLine: 2, token: "pg" }],
    },
  ],
  errors: [],
};

describe("layoutGraph", () => {
  it("returns identical JSON for the same graph and collapsed set", async () => {
    const collapsed = new Set(["src", "lib"]);
    const a = await layoutGraph(graph, collapsed);
    const b = await layoutGraph(graph, collapsed);
    expect(stableStringify(a)).toBe(stableStringify(b));
    expect(Object.keys(a.nodes).length).toBeGreaterThan(0);
    const xs = new Set(Object.values(a.nodes).map((box) => box.x));
    expect(xs.size).toBeGreaterThan(1);
  });

  it("places every visible node", async () => {
    const expanded = await layoutGraph(graph, new Set());
    for (const n of graph.nodes) {
      expect(expanded.nodes[n.id]).toBeDefined();
    }
    const collapsed = await layoutGraph(graph, new Set(["src", "lib"]));
    expect(collapsed.nodes["group:src"]).toBeDefined();
    expect(collapsed.nodes["group:lib"]).toBeDefined();
    expect(collapsed.nodes["store:pg"]).toBeDefined();
  });

  it("is unchanged when node and edge order is shuffled", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 20 }), async (seed) => {
        const shuffled: Graph = {
          ...graph,
          nodes: shuffle(graph.nodes, seed),
          edges: shuffle(graph.edges, seed + 7),
        };
        const collapsed = new Set(["src"]);
        const a = await layoutGraph(graph, collapsed);
        const b = await layoutGraph(shuffled, collapsed);
        expect(stableStringify(a)).toBe(stableStringify(b));
      }),
      { numRuns: 8 },
    );
  });
});

function shuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let s = seed;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}
