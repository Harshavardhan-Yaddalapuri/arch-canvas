import { describe, expect, it } from "vitest";
import { graphToSkeletons } from "../../src/skeletons.ts";
import { layoutGraph } from "../../src/layout.ts";
import type { Graph } from "../../src/types.ts";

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
  ],
  edges: [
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

describe("graphToSkeletons", () => {
  it("maps every element back to a node or edge and covers every node and edge", () => {
    const layout = layoutGraph(graph);
    const elements = graphToSkeletons(graph, layout);
    const ids = new Set(elements.map((el) => String(el.customData?.archId ?? "")));
    for (const node of graph.nodes) {
      expect(ids.has(node.id)).toBe(true);
    }
    for (const edge of graph.edges) {
      expect(ids.has(edge.id)).toBe(true);
    }
    for (const el of elements) {
      const archId = el.customData?.archId;
      expect(typeof archId).toBe("string");
      const known =
        graph.nodes.some((n) => n.id === archId) || graph.edges.some((e) => e.id === archId);
      expect(known).toBe(true);
    }
  });
});
