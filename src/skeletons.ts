import type { Graph, Layout } from "./types.ts";

type Skeleton = {
  type: "rectangle" | "arrow";
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label?: { text: string };
  customData: { archId: string; archRole: "node" | "edge" };
};

export function graphToSkeletons(graph: Graph, layout: Layout): Skeleton[] {
  const skeletons: Skeleton[] = [];
  for (const node of graph.nodes) {
    const box = layout.nodes[node.id];
    if (!box) continue;
    skeletons.push({
      type: "rectangle",
      id: `el-${node.id}`,
      x: box.x,
      y: box.y,
      width: box.w,
      height: box.h,
      label: { text: node.label },
      customData: { archId: node.id, archRole: "node" },
    });
  }
  for (const edge of graph.edges) {
    const from = layout.nodes[edge.from];
    const to = layout.nodes[edge.to];
    if (!from || !to) continue;
    skeletons.push({
      type: "arrow",
      id: `el-${edge.id}`,
      x: from.x + from.w,
      y: from.y + from.h / 2,
      width: to.x - (from.x + from.w),
      height: to.y + to.h / 2 - (from.y + from.h / 2),
      customData: { archId: edge.id, archRole: "edge" },
    });
  }
  return skeletons;
}
