import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  FIND_PATHS_MAX_HOPS,
  graphTools,
  READ_SPAN_MAX_CHARS,
  READ_SPAN_MAX_LINES,
} from "../../src/graphTools.ts";
import type { Graph, GraphEdge, GraphNode } from "../../src/types.ts";

const graph: Graph = {
  meta: { owner: "acme", repo: "demo", sha: "abc" },
  nodes: [
    {
      id: "module:src",
      kind: "module",
      label: "src",
      files: ["src/a.ts"],
      evidence: [{ path: "src/a.ts", startLine: 1, endLine: 1, token: "src" }],
    },
    {
      id: "store:pg",
      kind: "store",
      label: "pg",
      files: ["src/a.ts"],
      evidence: [{ path: "src/a.ts", startLine: 2, endLine: 2, token: "pg" }],
    },
    {
      id: "route:POST /login",
      kind: "route",
      label: "POST /login",
      files: ["src/a.ts"],
      evidence: [{ path: "src/a.ts", startLine: 3, endLine: 3, token: "/login" }],
    },
  ],
  edges: [
    {
      id: "edge:handles:module:src->route:POST /login",
      from: "module:src",
      to: "route:POST /login",
      kind: "handles",
      weight: 1,
      evidence: [{ path: "src/a.ts", startLine: 3, endLine: 3, token: "/login" }],
    },
    {
      id: "edge:writes:module:src->store:pg",
      from: "module:src",
      to: "store:pg",
      kind: "writes",
      weight: 1,
      evidence: [{ path: "src/a.ts", startLine: 2, endLine: 2, token: "pg" }],
    },
  ],
  errors: [],
};

const source = {
  "src/a.ts": ["export const src = 1;", "pg.connect();", "app.post('/login');", ...Array.from({ length: 50 }, (_, i) => `line ${i + 4}`)].join("\n"),
};

describe("graphTools", () => {
  const tools = graphTools(graph, source);

  it("finds nodes by query", () => {
    const hits = tools.find_nodes({ query: "login" });
    expect(hits.map((n) => n.id)).toEqual(["route:POST /login"]);
  });

  it("lists neighbors by direction", () => {
    const out = tools.neighbors({ nodeId: "module:src", direction: "out" });
    const inn = tools.neighbors({ nodeId: "store:pg", direction: "in" });
    expect(Array.isArray(out) ? out.map((n) => n.id).sort() : out).toEqual(["route:POST /login", "store:pg"]);
    expect(Array.isArray(inn) ? inn.map((n) => n.id) : inn).toEqual(["module:src"]);
  });

  it("returns evidence for a real edge and rejects a bad id", () => {
    const evidence = tools.get_evidence({ edgeId: "edge:writes:module:src->store:pg" });
    expect("evidence" in evidence ? evidence.evidence[0]?.token : evidence).toBe("pg");
    expect(tools.get_evidence({ edgeId: "edge:missing" })).toEqual({ error: "unknown edge" });
  });

  it("reads a span and rejects a missing path", () => {
    expect(tools.read_span({ path: "src/a.ts", start: 2, end: 3 })).toEqual({
      path: "src/a.ts",
      start: 2,
      end: 3,
      text: "pg.connect();\napp.post('/login');",
    });
    expect(tools.read_span({ path: "nope.ts", start: 1, end: 1 })).toEqual({ error: "unknown path" });
  });

  it("caps read_span size", () => {
    const wide = tools.read_span({ path: "src/a.ts", start: 1, end: 80 });
    expect("text" in wide).toBe(true);
    if ("text" in wide) {
      expect(wide.text.split("\n").length).toBeLessThanOrEqual(READ_SPAN_MAX_LINES);
      expect(wide.text.length).toBeLessThanOrEqual(READ_SPAN_MAX_CHARS);
    }
  });

  it("finds paths and rejects bad node ids", () => {
    expect(tools.find_paths({ fromId: "route:POST /login", toId: "store:pg", maxHops: 4 })).toEqual({
      paths: [],
    });
    const found = tools.find_paths({ fromId: "module:src", toId: "store:pg", maxHops: 2 });
    expect("paths" in found ? found.paths : found).toEqual([["edge:writes:module:src->store:pg"]]);
    expect(tools.find_paths({ fromId: "missing", toId: "store:pg", maxHops: 2 })).toEqual({
      error: "unknown node",
    });
  });

  it("rejects a bad neighbor id", () => {
    expect(tools.neighbors({ nodeId: "missing", direction: "out" })).toEqual({ error: "unknown node" });
  });

  it("returns only simple paths and finishes on random cyclic graphs", () => {
    fc.assert(
      fc.property(cyclicGraphArb, ({ graph, fromId, toId }) => {
        const started = Date.now();
        const result = graphTools(graph, {}).find_paths({ fromId, toId, maxHops: FIND_PATHS_MAX_HOPS });
        expect(Date.now() - started).toBeLessThan(500);
        expect("paths" in result).toBe(true);
        if (!("paths" in result)) return;
        const edges = new Map(graph.edges.map((edge) => [edge.id, edge]));
        for (const path of result.paths) {
          const seen = new Set<string>([fromId]);
          let node = fromId;
          for (const edgeId of path) {
            const edge = edges.get(edgeId);
            expect(edge?.from).toBe(node);
            expect(seen.has(edge!.to)).toBe(false);
            seen.add(edge!.to);
            node = edge!.to;
          }
          expect(node).toBe(toId);
        }
      }),
      { numRuns: 40 },
    );
  });
});

const cyclicGraphArb = fc
  .integer({ min: 3, max: 8 })
  .chain((count) =>
    fc.record({
      count: fc.constant(count),
      edges: fc.array(fc.tuple(fc.integer({ min: 0, max: count - 1 }), fc.integer({ min: 0, max: count - 1 })), {
        minLength: count,
        maxLength: count * 3,
      }),
      from: fc.integer({ min: 0, max: count - 1 }),
      to: fc.integer({ min: 0, max: count - 1 }),
    }),
  )
  .map(({ count, edges, from, to }) => {
    const nodes: GraphNode[] = Array.from({ length: count }, (_, i) => ({
      id: `n${i}`,
      kind: "module",
      label: `n${i}`,
      files: ["a.ts"],
      evidence: [{ path: "a.ts", startLine: 1, endLine: 1, token: "n" }],
    }));
    const graphEdges: GraphEdge[] = [];
    for (let i = 0; i < count; i += 1) {
      graphEdges.push({
        id: `cycle-${i}`,
        from: `n${i}`,
        to: `n${(i + 1) % count}`,
        kind: "imports",
        weight: 1,
        evidence: [{ path: "a.ts", startLine: 1, endLine: 1, token: "n" }],
      });
    }
    for (const [a, b] of edges) {
      if (a === b) continue;
      graphEdges.push({
        id: `e${a}-${b}-${graphEdges.length}`,
        from: `n${a}`,
        to: `n${b}`,
        kind: "imports",
        weight: 1,
        evidence: [{ path: "a.ts", startLine: 1, endLine: 1, token: "n" }],
      });
    }
    const graph: Graph = {
      meta: { owner: "acme", repo: "cycle", sha: "abc" },
      nodes,
      edges: graphEdges,
      errors: [],
    };
    return { graph, fromId: `n${from}`, toId: `n${to}` };
  });
