import { executeTool, TRACE_TOOLS, type GraphTools } from "./graphTools.ts";
import { ProviderError } from "./provider.ts";
import type { ChatMessage, ModelTurn, ToolSpec, TraceResult, UnverifiedHop } from "./traceTypes.ts";
import { validatePath } from "./validatePath.ts";
import type { Graph } from "./types.ts";

const TOOL_NAMES = new Set(["find_nodes", "neighbors", "get_evidence", "read_span", "find_paths"]);

export type TraceProvider = {
  chat(messages: ChatMessage[], tools: ToolSpec[]): Promise<ModelTurn>;
};

export async function runTrace(opts: {
  provider: TraceProvider;
  tools: GraphTools;
  graph: Graph;
  question: string;
  maxTurns: number;
  signal?: AbortSignal;
}): Promise<TraceResult> {
  const messages: ChatMessage[] = [
    {
      role: "system",
      content:
        "You trace a flow on a code graph. Use the tools. Then reply with JSON only: {\"path\":[edge ids],\"unverified\":[{\"from\",\"to\"}]}. Use only edge ids from the graph.",
    },
    { role: "user", content: opts.question },
  ];
  let turns = 0;
  while (turns < opts.maxTurns) {
    if (opts.signal?.aborted) {
      return { verifiedPath: [], unverified: [], turns, error: { kind: "cancelled", message: "trace cancelled" } };
    }
    turns += 1;
    let turn: ModelTurn;
    try {
      turn = await opts.provider.chat(messages, [...TRACE_TOOLS]);
    } catch (err) {
      if (opts.signal?.aborted) {
        return { verifiedPath: [], unverified: [], turns, error: { kind: "cancelled", message: "trace cancelled" } };
      }
      return { verifiedPath: [], unverified: [], turns, error: mapProviderError(err) };
    }
    if (opts.signal?.aborted) {
      return { verifiedPath: [], unverified: [], turns, error: { kind: "cancelled", message: "trace cancelled" } };
    }
    if (turn.toolCalls && turn.toolCalls.length > 0) {
      messages.push({
        role: "assistant",
        content: turn.text ?? "",
        toolCalls: turn.toolCalls,
      });
      for (const call of turn.toolCalls) {
        if (!TOOL_NAMES.has(call.name) || !argsLookValid(call.arguments)) {
          return {
            verifiedPath: [],
            unverified: [],
            turns,
            error: { kind: "malformedTool", message: "malformed tool call" },
          };
        }
        const result = executeTool(opts.tools, call.name, call.arguments);
        messages.push({
          role: "tool",
          toolCallId: call.id,
          name: call.name,
          content: JSON.stringify(result),
        });
      }
      continue;
    }
    const parsed = parseFinal(turn.text ?? "");
    if (!parsed) {
      return {
        verifiedPath: [],
        unverified: [],
        turns,
        error: { kind: "malformedTool", message: "malformed tool call" },
      };
    }
    const checked = validatePath(opts.graph, parsed.path);
    const extra = parsed.unverified.filter((hop) => !hasEdge(opts.graph, hop.from, hop.to));
    return {
      verifiedPath: checked.verifiedPath,
      unverified: [...checked.unverified, ...extra],
      turns,
    };
  }
  return {
    verifiedPath: [],
    unverified: [],
    turns,
    error: { kind: "turnCap", message: "trace hit the turn cap" },
  };
}

function argsLookValid(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") {
    try {
      JSON.parse(value);
      return true;
    } catch {
      return false;
    }
  }
  return typeof value === "object";
}

function parseFinal(text: string): { path: string[]; unverified: UnverifiedHop[] } | null {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const json = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    if (!json || typeof json !== "object") return null;
    const rec = json as { path?: unknown; unverified?: unknown };
    if (!Array.isArray(rec.path) || rec.path.some((id) => typeof id !== "string")) return null;
    const unverified: UnverifiedHop[] = [];
    if (Array.isArray(rec.unverified)) {
      for (const item of rec.unverified) {
        if (!item || typeof item !== "object") continue;
        const hop = item as { from?: unknown; to?: unknown };
        unverified.push({
          from: typeof hop.from === "string" ? hop.from : undefined,
          to: typeof hop.to === "string" ? hop.to : undefined,
          reason: "no graph edge",
        });
      }
    }
    return { path: rec.path as string[], unverified };
  } catch {
    return null;
  }
}

function hasEdge(graph: Graph, from?: string, to?: string): boolean {
  if (!from || !to) return false;
  return graph.edges.some((edge) => edge.from === from && edge.to === to);
}

function mapProviderError(err: unknown): TraceResult["error"] {
  if (err instanceof ProviderError) {
    if (err.kind === "unauthorized") return { kind: "unauthorized", message: "provider rejected the key" };
    if (err.kind === "rateLimited") return { kind: "rateLimited", message: "provider rate limit exceeded" };
    if (err.kind === "malformed") return { kind: "malformedTool", message: "malformed tool call" };
    return { kind: "network", message: "network or CORS failure" };
  }
  return { kind: "network", message: "network or CORS failure" };
}
