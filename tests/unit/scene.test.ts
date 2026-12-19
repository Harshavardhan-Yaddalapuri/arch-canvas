import { describe, expect, it } from "vitest";
import { graphToScene } from "../../src/scene.ts";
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

describe("graphToScene", () => {
  it("maps every node and edge to an element with customData ids", async () => {
    const layout = await layoutGraph(graph, new Set());
    const elements = graphToScene(graph, layout);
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
        graph.nodes.some((n) => n.id === archId) ||
        graph.edges.some((e) => e.id === archId) ||
        String(archId).startsWith("group:") ||
        String(archId).startsWith("frame:");
      expect(known).toBe(true);
    }
  });

  it("keeps a moved node position after regeneration", async () => {
    const layout = await layoutGraph(graph, new Set());
    const first = graphToScene(graph, layout);
    const moved = first.map((el) =>
      el.customData?.archId === "module:src" ? { ...el, x: 900, y: 640 } : el,
    );
    const next = graphToScene(graph, layout, moved);
    const node = next.find((el) => el.customData?.archId === "module:src");
    expect(node?.x).toBe(900);
    expect(node?.y).toBe(640);
  });
});
