import type { Graph, Layout } from "./types.ts";

const COL: Record<string, number> = {
  package: 0,
  module: 1,
  route: 2,
  store: 3,
  queue: 4,
  external: 5,
};

export function layoutGraph(graph: Graph): Layout {
  const nodes: Layout["nodes"] = {};
  const counts: Record<string, number> = {};
  for (const node of graph.nodes) {
    const col = COL[node.kind] ?? 1;
    const row = counts[node.kind] ?? 0;
    counts[node.kind] = row + 1;
    nodes[node.id] = {
      x: 40 + col * 260,
      y: 40 + row * 110,
      w: 200,
      h: 72,
    };
  }
  return { nodes };
}
