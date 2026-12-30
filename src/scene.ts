import type { Graph, Layout, NodeKind } from "./types.ts";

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
  customData: { archId: string; archRole: "node" | "edge" | "group"; traceHop?: number };
  startId?: string;
  endId?: string;
};

type Box = { x: number; y: number; width: number; height: number };

/** Box colour by what the part is. The sidebar's key uses the same values. */
export const KIND_FILL: Record<NodeKind, string> = {
  module: "#cfeadd",
  route: "#ffe08a",
  store: "#ffc9b8",
  external: "#c9dcff",
  queue: "#e6d3f5",
  package: "#eceeed",
};
const FRAME_FILL = "#f1f8f4";
const INK = "#12332b";
const LINE = "#6f8f85";

const positionStores = new Map<string, Map<string, Box>>();
let activeScope = "";

export function sceneScope(graph: Graph): string {
  return `${graph.meta.owner}/${graph.meta.repo}@${graph.meta.sha}`;
}

export function rememberPositions(
  elements: { customData?: { archId?: string }; x: number; y: number; width: number; height: number }[],
  scope = activeScope,
): void {
  if (scope === "") return;
  let store = positionStores.get(scope);
  if (!store) {
    store = new Map();
    positionStores.set(scope, store);
  }
  for (const el of elements) {
    const id = el.customData?.archId;
    if (typeof id !== "string" || id === "") continue;
    store.set(id, { x: el.x, y: el.y, width: el.width, height: el.height });
  }
}

export function graphToScene(
  graph: Graph,
  layout: Layout,
  previous?: SceneElement[],
): SceneElement[] {
  activeScope = sceneScope(graph);
  const restore = previous !== undefined && previous.length > 0;
  if (restore) rememberPositions(previous, activeScope);
  const store = restore ? positionStores.get(activeScope) : undefined;
  const prev = new Map<string, SceneElement>();
  for (const el of previous ?? []) {
    const id = el.customData?.archId;
    if (typeof id === "string") prev.set(id, el);
  }
  const elements: SceneElement[] = [];
  const placed = new Map<string, SceneElement>();
  for (const id of Object.keys(layout.nodes).sort()) {
    const box = layout.nodes[id];
    if (!box) continue;
    const kept = prev.get(id) ?? store?.get(id);
    const isGroup = id.startsWith("group:") || id.startsWith("frame:");
    const node = graph.nodes.find((n) => n.id === id);
    if (!node && !isGroup) continue;
    const element: SceneElement = {
      id: `el-${id}`,
      type: "rectangle",
      x: kept ? kept.x : box.x,
      y: kept ? kept.y : box.y,
      width: kept ? kept.width : box.w,
      height: kept ? kept.height : box.h,
      roughness: 1,
      strokeColor: INK,
      backgroundColor: id.startsWith("frame:") ? FRAME_FILL : KIND_FILL[node?.kind ?? "module"],
      fillStyle: "solid",
      label: { text: node?.label ?? id.replace(/^group:/, "").replace(/^frame:/, "") },
      customData: { archId: id, archRole: isGroup ? "group" : "node" },
    };
    elements.push(element);
    placed.set(id, element);
  }
  for (const edge of graph.edges) {
    const fromId = layout.nodes[edge.from] ? edge.from : remapCollapsed(edge.from, layout);
    const toId = layout.nodes[edge.to] ? edge.to : remapCollapsed(edge.to, layout);
    const from = placed.get(fromId);
    const to = placed.get(toId);
    if (!from || !to || from === to) continue;
    const archId = sceneEdgeId(edge, layout);
    if (elements.some((el) => el.customData.archId === archId)) continue;
    const x = from.x + from.width;
    const y = from.y + from.height / 2;
    elements.push({
      id: `el-${archId}`,
      type: "arrow",
      x,
      y,
      width: to.x - x,
      height: to.y + to.height / 2 - y,
      roughness: 1,
      strokeColor: LINE,
      backgroundColor: "transparent",
      fillStyle: "hachure",
      customData: { archId, archRole: "edge" },
      startId: from.id,
      endId: to.id,
    });
  }
  return elements;
}

export function sceneEdgeId(edge: { id: string; from: string; to: string; kind: string }, layout: Layout): string {
  const fromId = layout.nodes[edge.from] ? edge.from : remapCollapsed(edge.from, layout);
  const toId = layout.nodes[edge.to] ? edge.to : remapCollapsed(edge.to, layout);
  return layout.nodes[edge.from] && layout.nodes[edge.to] ? edge.id : `edge:${edge.kind}:${fromId}->${toId}`;
}

function remapCollapsed(nodeId: string, layout: Layout): string {
  if (!nodeId.startsWith("module:")) return nodeId;
  const dir = nodeId.slice("module:".length);
  const group = dir === "." || !dir.includes("/") ? dir : dir.slice(0, dir.indexOf("/"));
  const collapsed = `group:${group}`;
  return layout.nodes[collapsed] ? collapsed : nodeId;
}
