import type { Graph } from "./types.ts";
import type { UnverifiedHop } from "./traceTypes.ts";

export function validatePath(
  graph: Graph,
  edgeIds: string[],
): { verifiedPath: string[]; unverified: UnverifiedHop[] } {
  const byId = new Map(graph.edges.map((edge) => [edge.id, edge]));
  const verifiedPath: string[] = [];
  const unverified: UnverifiedHop[] = [];
  for (const edgeId of edgeIds) {
    const edge = byId.get(edgeId);
    if (!edge) {
      unverified.push({ edgeId, reason: "unknown edge" });
      continue;
    }
    if (edge.evidence.length === 0) {
      unverified.push({ edgeId, reason: "missing evidence" });
      continue;
    }
    verifiedPath.push(edgeId);
  }
  return { verifiedPath, unverified };
}
