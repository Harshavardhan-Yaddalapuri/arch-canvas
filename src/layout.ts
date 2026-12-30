import { cmp } from "./stable.ts";
import type { Graph, GraphEdge, GraphNode, Layout, LayoutBox } from "./types.ts";

type ElkInstance = {
  layout(graph: ElkGraph): Promise<ElkNode>;
};

async function createElk(): Promise<ElkInstance> {
  if (typeof window !== "undefined") {
    const { default: ELK } = await import("elkjs/lib/elk-api.js");
    return new ELK({ workerUrl: "/elk-worker.min.js" });
  }
  const { default: ELK } = await import("elkjs/lib/elk.bundled.js");
  return new ELK();
}

const NODE_W = 220;
const NODE_H = 72;
const GROUP_PAD = 24;

type ElkNode = {
  id: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  children?: ElkNode[];
  layoutOptions?: Record<string, string>;
};

type ElkEdge = {
  id: string;
  sources: string[];
  targets: string[];
};

type ElkGraph = ElkNode & { edges: ElkEdge[] };

export function moduleGroupId(node: GraphNode): string | null {
  if (node.kind !== "module") return null;
  const dir = node.id.startsWith("module:") ? node.id.slice("module:".length) : node.label;
  if (dir === "." || dir === "") return ".";
  const slash = dir.indexOf("/");
  return slash === -1 ? dir : dir.slice(0, slash);
}

export function groupIds(graph: Graph): string[] {
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    const group = moduleGroupId(node);
    if (group) ids.add(group);
  }
  return [...ids].sort(cmp);
}

export async function layoutGraph(graph: Graph, collapsed: Set<string> = new Set()): Promise<Layout> {
  const visible = visibleGraph(graph, collapsed);
  try {
    return await elkLayout(visible.nodes, visible.edges, collapsed);
  } catch {
    return { ...gridLayout(visible.nodes), fallback: true };
  }
}

function visibleGraph(
  graph: Graph,
  collapsed: Set<string>,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const groups = new Map<string, GraphNode[]>();
  for (const node of [...graph.nodes].sort((a, b) => cmp(a.id, b.id))) {
    const group = moduleGroupId(node);
    if (group && collapsed.has(group)) {
      const list = groups.get(group) ?? [];
      list.push(node);
      groups.set(group, list);
      continue;
    }
    nodes.push(node);
  }
  for (const group of [...groups.keys()].sort(cmp)) {
    const members = groups.get(group) ?? [];
    nodes.push({
      id: `group:${group}`,
      kind: "module",
      label: group,
      files: members.flatMap((m) => m.files).sort(cmp),
      evidence: members.flatMap((m) => m.evidence),
    });
  }
  const idMap = new Map<string, string>();
  for (const node of graph.nodes) {
    const group = moduleGroupId(node);
    if (group && collapsed.has(group)) idMap.set(node.id, `group:${group}`);
    else idMap.set(node.id, node.id);
  }
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  for (const edge of [...graph.edges].sort((a, b) => cmp(a.id, b.id))) {
    const from = idMap.get(edge.from) ?? edge.from;
    const to = idMap.get(edge.to) ?? edge.to;
    if (from === to) continue;
    const id = `edge:${edge.kind}:${from}->${to}`;
    if (seen.has(id)) continue;
    seen.add(id);
    edges.push({ ...edge, id, from, to });
  }
  nodes.sort((a, b) => cmp(a.id, b.id));
  return { nodes, edges };
}

async function elkLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  collapsed: Set<string>,
): Promise<Layout> {
  const elk = await createElk();
  const children: ElkNode[] = [];
  const grouped = new Map<string, GraphNode[]>();
  const roots: GraphNode[] = [];
  for (const node of nodes) {
    const group = moduleGroupId(node);
    if (group && !collapsed.has(group) && node.id.startsWith("module:")) {
      const list = grouped.get(group) ?? [];
      list.push(node);
      grouped.set(group, list);
    } else {
      roots.push(node);
    }
  }
  for (const group of [...grouped.keys()].sort(cmp)) {
    const members = (grouped.get(group) ?? []).sort((a, b) => cmp(a.id, b.id));
    children.push({
      id: `frame:${group}`,
      layoutOptions: { "elk.padding": `[top=${GROUP_PAD},left=12,bottom=12,right=12]` },
      children: members.map((node) => ({ id: node.id, width: NODE_W, height: NODE_H })),
    });
  }
  for (const node of roots.sort((a, b) => cmp(a.id, b.id))) {
    children.push({ id: node.id, width: NODE_W, height: NODE_H });
  }
  // Boxes with no link would each take a row of their own. Lay out what is linked, then pack the rest below it.
  const linked = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
  const loose = children.filter((child) => !child.children && !linked.has(child.id));
  const placed = children.filter((child) => child.children || linked.has(child.id));
  const elkEdges: ElkEdge[] = [...edges]
    .sort((a, b) => cmp(a.id, b.id))
    .map((edge) => ({ id: edge.id, sources: [edge.from], targets: [edge.to] }));
  const laid = await elk.layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.layered.crossingMinimization.semiInteractive": "true",
      "elk.randomSeed": "1",
      // Without this ELK ignores links into an open folder and piles its routes on top of it.
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.aspectRatio": "1.1",
    },
    children: placed,
    edges: elkEdges,
  });

  const boxes: Record<string, LayoutBox> = {};
  flatten(laid, 0, 0, boxes);
  const wrapped = wrapTallColumns(boxes, edges);
  packBelow(
    wrapped,
    loose.map((child) => child.id),
  );
  return { nodes: wrapped };
}

const GAP_X = 24;
const GAP_Y = 20;

function packBelow(boxes: Record<string, LayoutBox>, ids: string[]): void {
  const placed = Object.values(boxes);
  const left = Math.min(...placed.map((box) => box.x), Number.POSITIVE_INFINITY);
  const x0 = Number.isFinite(left) ? left : 12;
  const y0 = placed.length > 0 ? Math.max(...placed.map((box) => box.y + box.h)) + 56 : 12;
  const width = Math.max(4 * (NODE_W + GAP_X), ...placed.map((box) => box.x + box.w - x0 + GAP_X));
  const perRow = Math.floor(width / (NODE_W + GAP_X));
  ids.forEach((id, index) => {
    boxes[id] = {
      x: x0 + (index % perRow) * (NODE_W + GAP_X),
      y: y0 + Math.floor(index / perRow) * (NODE_H + GAP_Y),
      w: NODE_W,
      h: NODE_H,
    };
  });
}

const COLUMN_MAX = 8;

/**
 * A folder with 23 routes becomes one column 23 boxes tall, which no screen can show at a readable size.
 * Split each such column into several side by side, and move everything to its right along.
 * Columns that contain or overlap an open folder frame are left as they are.
 */
function wrapTallColumns(boxes: Record<string, LayoutBox>, edges: GraphEdge[]): Record<string, LayoutBox> {
  const out: Record<string, LayoutBox> = {};
  for (const [id, box] of Object.entries(boxes)) out[id] = { ...box };
  const frames = Object.entries(out)
    .filter(([id]) => id.startsWith("frame:"))
    .map(([, box]) => box);
  const inFrame = (box: LayoutBox) => frames.some((f) => box.x >= f.x && box.x <= f.x + f.w);
  const columns = [...new Set(Object.values(out).map((box) => box.x))].sort((a, b) => b - a);
  for (const x of columns) {
    const ids = Object.keys(out)
      .filter((id) => out[id]?.x === x)
      .sort((a, b) => (out[a]?.y ?? 0) - (out[b]?.y ?? 0) || cmp(a, b));
    if (ids.length <= COLUMN_MAX || ids.some((id) => inFrame(out[id] as LayoutBox))) continue;
    const cols = Math.ceil(ids.length / COLUMN_MAX);
    const rows = Math.ceil(ids.length / cols);
    const extra = (cols - 1) * (NODE_W + GAP_X);
    // Keep the block level with whatever links to it, or its arrows cross the whole map.
    const members = new Set(ids);
    const partners = edges
      .flatMap((e) => (members.has(e.from) ? [e.to] : members.has(e.to) ? [e.from] : []))
      .filter((id) => !members.has(id))
      .flatMap((id) => (out[id] ? [out[id]] : []));
    const middle = partners.reduce((sum, box) => sum + box.y + box.h / 2, 0) / (partners.length || 1);
    const top = Math.round(middle - (rows * (NODE_H + GAP_Y) - GAP_Y) / 2);
    for (const box of Object.values(out)) if (box.x > x) box.x += extra;
    ids.forEach((id, index) => {
      const box = out[id] as LayoutBox;
      box.x = x + Math.floor(index / rows) * (NODE_W + GAP_X);
      box.y = top + (index % rows) * (NODE_H + GAP_Y);
    });
  }
  return out;
}

function flatten(node: ElkNode, ox: number, oy: number, boxes: Record<string, LayoutBox>): void {
  const x = ox + (node.x ?? 0);
  const y = oy + (node.y ?? 0);
  if (node.id !== "root" && !node.id.startsWith("frame:")) {
    boxes[node.id] = {
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(node.width ?? NODE_W),
      h: Math.round(node.height ?? NODE_H),
    };
  }
  if (node.id.startsWith("frame:")) {
    boxes[node.id] = {
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(node.width ?? NODE_W),
      h: Math.round(node.height ?? NODE_H),
    };
  }
  const children = [...(node.children ?? [])].sort((a, b) => cmp(a.id, b.id));
  for (const child of children) {
    flatten(child, node.id === "root" ? 0 : x, node.id === "root" ? 0 : y, boxes);
  }
}

function gridLayout(nodes: GraphNode[]): Layout {
  const boxes: Record<string, LayoutBox> = {};
  const ordered = [...nodes].sort((a, b) => cmp(a.id, b.id));
  ordered.forEach((node, index) => {
    boxes[node.id] = {
      x: 40 + (index % 4) * 260,
      y: 40 + Math.floor(index / 4) * 110,
      w: NODE_W,
      h: NODE_H,
    };
  });
  return { nodes: boxes };
}
