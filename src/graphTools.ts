import type { Graph, GraphEdge, GraphNode } from "./types.ts";
import type { SourceCache } from "./traceTypes.ts";

export const READ_SPAN_MAX_LINES = 40;
export const READ_SPAN_MAX_CHARS = 4000;
export const FIND_PATHS_MAX_HOPS = 8;
export const FIND_PATHS_MAX_RESULTS = 8;
export const FIND_PATHS_MAX_STATES = 4096;

export type GraphTools = {
  find_nodes(args: { query: string }): GraphNode[];
  neighbors(args: { nodeId: string; direction: string }): GraphNode[] | { error: string };
  get_evidence(args: { edgeId: string }): { evidence: GraphEdge["evidence"] } | { error: string };
  read_span(args: { path: string; start: number; end: number }):
    | { path: string; start: number; end: number; text: string }
    | { error: string };
  find_paths(args: { fromId: string; toId: string; maxHops: number }):
    | { paths: string[][] }
    | { error: string };
};

export const TRACE_TOOLS = [
  {
    name: "find_nodes",
    description: "Find graph nodes whose id, label, or kind contains the query.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "neighbors",
    description: "List neighbor nodes. direction is in, out, or both.",
    parameters: {
      type: "object",
      properties: {
        nodeId: { type: "string" },
        direction: { type: "string" },
      },
      required: ["nodeId", "direction"],
    },
  },
  {
    name: "get_evidence",
    description: "Return file:line evidence for one edge id.",
    parameters: {
      type: "object",
      properties: { edgeId: { type: "string" } },
      required: ["edgeId"],
    },
  },
  {
    name: "read_span",
    description: "Read cached source lines. The result is capped.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string" },
        start: { type: "number" },
        end: { type: "number" },
      },
      required: ["path", "start", "end"],
    },
  },
  {
    name: "find_paths",
    description: "Find directed edge-id paths from one node id to another.",
    parameters: {
      type: "object",
      properties: {
        fromId: { type: "string" },
        toId: { type: "string" },
        maxHops: { type: "number" },
      },
      required: ["fromId", "toId", "maxHops"],
    },
  },
] as const;

export function graphTools(graph: Graph, sourceCache: SourceCache): GraphTools {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const edges = new Map(graph.edges.map((edge) => [edge.id, edge]));

  return {
    find_nodes(args) {
      const needle = String(args.query ?? "").toLowerCase();
      return graph.nodes.filter((node) => `${node.id} ${node.label} ${node.kind}`.toLowerCase().includes(needle));
    },
    neighbors(args) {
      if (!nodes.has(args.nodeId)) return { error: "unknown node" };
      const direction = args.direction === "in" || args.direction === "out" ? args.direction : "both";
      const ids = new Set<string>();
      for (const edge of graph.edges) {
        if ((direction === "out" || direction === "both") && edge.from === args.nodeId) ids.add(edge.to);
        if ((direction === "in" || direction === "both") && edge.to === args.nodeId) ids.add(edge.from);
      }
      return [...ids].map((id) => nodes.get(id)).filter((node): node is GraphNode => node !== undefined);
    },
    get_evidence(args) {
      const edge = edges.get(args.edgeId);
      if (!edge) return { error: "unknown edge" };
      return { evidence: edge.evidence };
    },
    read_span(args) {
      const source = sourceCache[args.path];
      if (source === undefined) return { error: "unknown path" };
      const lines = source.split(/\n/);
      const start = Math.max(1, Math.floor(args.start));
      let end = Math.max(start, Math.floor(args.end));
      if (end - start + 1 > READ_SPAN_MAX_LINES) end = start + READ_SPAN_MAX_LINES - 1;
      if (end > lines.length) end = lines.length;
      let text = lines.slice(start - 1, end).join("\n");
      if (text.length > READ_SPAN_MAX_CHARS) text = text.slice(0, READ_SPAN_MAX_CHARS);
      return { path: args.path, start, end, text };
    },
    find_paths(args) {
      if (!nodes.has(args.fromId) || !nodes.has(args.toId)) return { error: "unknown node" };
      const maxHops = Math.min(FIND_PATHS_MAX_HOPS, Math.max(1, Math.floor(args.maxHops) || 1));
      const outgoing = new Map<string, GraphEdge[]>();
      for (const edge of graph.edges) {
        const list = outgoing.get(edge.from) ?? [];
        list.push(edge);
        outgoing.set(edge.from, list);
      }
      const paths: string[][] = [];
      const queue: { node: string; path: string[]; visited: Set<string> }[] = [
        { node: args.fromId, path: [], visited: new Set([args.fromId]) },
      ];
      let explored = 0;
      while (queue.length > 0 && paths.length < FIND_PATHS_MAX_RESULTS && explored < FIND_PATHS_MAX_STATES) {
        const current = queue.shift();
        if (!current) break;
        explored += 1;
        if (current.path.length >= maxHops) continue;
        for (const edge of outgoing.get(current.node) ?? []) {
          if (current.visited.has(edge.to)) continue;
          const nextPath = [...current.path, edge.id];
          if (edge.to === args.toId) {
            paths.push(nextPath);
            if (paths.length >= FIND_PATHS_MAX_RESULTS) break;
            continue;
          }
          const visited = new Set(current.visited);
          visited.add(edge.to);
          queue.push({ node: edge.to, path: nextPath, visited });
        }
      }
      return { paths };
    },
  };
}

export function executeTool(tools: GraphTools, name: string, rawArgs: unknown): unknown {
  const args = asRecord(rawArgs);
  if (name === "find_nodes") return tools.find_nodes({ query: String(args.query ?? "") });
  if (name === "neighbors") {
    return tools.neighbors({ nodeId: String(args.nodeId ?? ""), direction: String(args.direction ?? "both") });
  }
  if (name === "get_evidence") return tools.get_evidence({ edgeId: String(args.edgeId ?? "") });
  if (name === "read_span") {
    return tools.read_span({
      path: String(args.path ?? ""),
      start: Number(args.start ?? 1),
      end: Number(args.end ?? 1),
    });
  }
  if (name === "find_paths") {
    return tools.find_paths({
      fromId: String(args.fromId ?? ""),
      toId: String(args.toId ?? ""),
      maxHops: Number(args.maxHops ?? 4),
    });
  }
  return { error: "unknown tool" };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return asRecord(JSON.parse(value) as unknown);
    } catch {
      return {};
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}
