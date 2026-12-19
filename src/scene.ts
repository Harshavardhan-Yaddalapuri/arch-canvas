import type { Graph, Layout, NodeKind } from "./types.ts";

export type SceneElement = {
  id: string;
  type: "rectangle" | "text" | "arrow";
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: "hachure" | "solid";
  strokeWidth: number;
  strokeStyle: "solid";
  roundness: { type: 3 } | null;
  roughness: number;
  opacity: number;
  seed: number;
  version: number;
  versionNonce: number;
  index: null;
  isDeleted: boolean;
  groupIds: string[];
  frameId: null;
  boundElements: { id: string; type: "text" | "arrow" }[] | null;
  updated: number;
  link: null;
  locked: boolean;
  customData: { archId: string; archRole: "node" | "edge" };
  text?: string;
  fontSize?: number;
  fontFamily?: number;
  textAlign?: string;
  verticalAlign?: string;
  containerId?: string;
  originalText?: string;
  autoResize?: boolean;
  lineHeight?: number;
  points?: number[][];
  lastCommittedPoint?: null;
  startBinding?: null;
  endBinding?: null;
  startArrowhead?: null;
  endArrowhead?: string;
};

export function graphToScene(graph: Graph, layout: Layout): SceneElement[] {
  const elements: SceneElement[] = [];
  for (const node of graph.nodes) {
    const box = layout.nodes[node.id];
    if (!box) continue;
    elements.push({
      id: `el-${node.id}`,
      type: "rectangle",
      x: box.x,
      y: box.y,
      width: box.w,
      height: box.h,
      angle: 0,
      strokeColor: colorFor(node.kind),
      backgroundColor: "transparent",
      fillStyle: "hachure",
      strokeWidth: 2,
      strokeStyle: "solid",
      roughness: 1,
      opacity: 100,
      seed: seedOf(node.id),
      version: 1,
      versionNonce: seedOf(node.id) + 1,
      index: null,
      isDeleted: false,
      groupIds: [],
      frameId: null,
      boundElements: [{ id: `tx-${node.id}`, type: "text" }],
      updated: 1,
      link: null,
      locked: false,
      roundness: { type: 3 },
      customData: { archId: node.id, archRole: "node" },
    });
    elements.push({
      id: `tx-${node.id}`,
      type: "text",
      x: box.x + 8,
      y: box.y + 20,
      width: box.w - 16,
      height: 28,
      angle: 0,
      strokeColor: "#1e1e1e",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 1,
      strokeStyle: "solid",
      roundness: null,
      roughness: 1,
      opacity: 100,
      seed: seedOf(node.id) + 2,
      version: 1,
      versionNonce: seedOf(node.id) + 3,
      index: null,
      isDeleted: false,
      groupIds: [],
      frameId: null,
      boundElements: null,
      updated: 1,
      link: null,
      locked: false,
      text: node.label,
      fontSize: 16,
      fontFamily: 1,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: `el-${node.id}`,
      originalText: node.label,
      autoResize: true,
      lineHeight: 1.25,
      customData: { archId: node.id, archRole: "node" },
    });
  }
  for (const edge of graph.edges) {
    const from = layout.nodes[edge.from];
    const to = layout.nodes[edge.to];
    if (!from || !to) continue;
    const x1 = from.x + from.w;
    const y1 = from.y + from.h / 2;
    const x2 = to.x;
    const y2 = to.y + to.h / 2;
    elements.push({
      id: `el-${edge.id}`,
      type: "arrow",
      x: x1,
      y: y1,
      width: x2 - x1,
      height: y2 - y1,
      angle: 0,
      strokeColor: "#495057",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 1,
      strokeStyle: "solid",
      roundness: null,
      roughness: 1,
      opacity: 100,
      seed: seedOf(edge.id),
      version: 1,
      versionNonce: seedOf(edge.id) + 1,
      index: null,
      isDeleted: false,
      groupIds: [],
      frameId: null,
      boundElements: null,
      updated: 1,
      link: null,
      locked: false,
      points: [
        [0, 0],
        [x2 - x1, y2 - y1],
      ],
      lastCommittedPoint: null,
      startBinding: null,
      endBinding: null,
      startArrowhead: null,
      endArrowhead: "arrow",
      customData: { archId: edge.id, archRole: "edge" },
    });
  }
  return elements;
}

function colorFor(kind: NodeKind): string {
  switch (kind) {
    case "module":
      return "#1971c2";
    case "route":
      return "#2f9e44";
    case "store":
      return "#e67700";
    case "external":
      return "#9c36b5";
    case "queue":
      return "#0c8599";
    case "package":
      return "#868e96";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function seedOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return (h % 100000) + 1;
}
