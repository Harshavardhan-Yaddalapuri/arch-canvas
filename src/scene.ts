import type { Graph, Layout } from "./types.ts";

export type SceneElement = {
  id: string;
  type: "rectangle" | "arrow";
  x: number;
  y: number;
  width: number;
  height: number;
  roughness: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: string;
  label?: { text: string };
  customData: { archId: string; archRole: "node" | "edge" | "group" };
};

const positionStore = new Map<string, { x: number; y: number; width: number; height: number }>();

export function rememberPositions(elements: { customData?: { archId?: string }; x: number; y: number; width: number; height: number }[]): void {
  for (const el of elements) {
    const id = el.customData?.archId;
    if (typeof id !== "string" || id === "") continue;
    positionStore.set(id, { x: el.x, y: el.y, width: el.width, height: el.height });
  }
}

export function graphToScene(
  graph: Graph,
  layout: Layout,
  previous?: SceneElement[],
): SceneElement[] {
  if (previous) rememberPositions(previous);
  const prev = new Map<string, SceneElement>();
  for (const el of previous ?? []) {
    const id = el.customData?.archId;
    if (typeof id === "string") prev.set(id, el);
  }
  const elements: SceneElement[] = [];
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  for (const id of Object.keys(layout.nodes).sort()) {
    const box = layout.nodes[id];
    if (!box) continue;
    const kept = prev.get(id) ?? (previous ? positionStore.get(id) : undefined);
    const isGroup = id.startsWith("group:") || id.startsWith("frame:");
    const node = graph.nodes.find((n) => n.id === id);
    if (!node && !isGroup) continue;
    elements.push({
      id: `el-${id}`,
      type: "rectangle",
      x: kept ? kept.x : box.x,
      y: kept ? kept.y : box.y,
      width: kept ? kept.width : box.w,
      height: kept ? kept.height : box.h,
      roughness: 1,
      strokeColor: "#1e1e1e",
      backgroundColor: isGroup ? "#fff3bf" : "#ffffff",
      fillStyle: "hachure",
      label: { text: node?.label ?? id.replace(/^group:/, "").replace(/^frame:/, "") },
      customData: { archId: id, archRole: isGroup ? "group" : "node" },
    });
    nodeIds.delete(id);
  }
  for (const edge of graph.edges) {
    const fromId = layout.nodes[edge.from] ? edge.from : remapCollapsed(edge.from, layout);
    const toId = layout.nodes[edge.to] ? edge.to : remapCollapsed(edge.to, layout);
    const from = layout.nodes[fromId];
    const to = layout.nodes[toId];
    if (!from || !to) continue;
    const archId = layout.nodes[edge.from] && layout.nodes[edge.to] ? edge.id : `edge:${edge.kind}:${fromId}->${toId}`;
    if (elements.some((el) => el.customData.archId === archId)) continue;
    const kept = prev.get(archId);
    elements.push({
      id: `el-${archId}`,
      type: "arrow",
      x: kept ? kept.x : from.x + from.w,
      y: kept ? kept.y : from.y + from.h / 2,
      width: kept ? kept.width : to.x - (from.x + from.w),
      height: kept ? kept.height : to.y + to.h / 2 - (from.y + from.h / 2),
      roughness: 1,
      strokeColor: "#1e1e1e",
      backgroundColor: "transparent",
      fillStyle: "hachure",
      customData: { archId, archRole: "edge" },
    });
  }
  return elements;
}

function remapCollapsed(nodeId: string, layout: Layout): string {
  if (!nodeId.startsWith("module:")) return nodeId;
  const dir = nodeId.slice("module:".length);
  const group = dir === "." || !dir.includes("/") ? dir : dir.slice(0, dir.indexOf("/"));
  const collapsed = `group:${group}`;
  return layout.nodes[collapsed] ? collapsed : nodeId;
}
