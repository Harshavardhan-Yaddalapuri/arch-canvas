import { readFileSync } from "node:fs";
import { join } from "node:path";
import { graphTools } from "../src/graphTools.ts";
import { runTrace, type TraceProvider } from "../src/runTrace.ts";
import { scoreTrace } from "../src/scoreTrace.ts";
import type { Graph } from "../src/types.ts";
import type { ChatMessage, ModelTurn } from "../src/traceTypes.ts";

export type EvalQuestion = {
  id: string;
  repo: string;
  question: string;
  expectedPath: string[];
};

export type EvalReport = {
  total: number;
  passed: number;
  accuracy: number;
  results: { id: string; ok: boolean; kind: string; predicted: string[] }[];
};

export function loadEvalQuestions(root = process.cwd()): EvalQuestion[] {
  const raw = JSON.parse(readFileSync(join(root, "fixtures/trace-eval.json"), "utf8")) as {
    questions: EvalQuestion[];
  };
  return raw.questions;
}

export function loadBundledGraphSync(repo: string, root = process.cwd()): Graph {
  return JSON.parse(readFileSync(join(root, "bundled", repo, "graph.json"), "utf8")) as Graph;
}

export function mockProviderFor(question: EvalQuestion): TraceProvider {
  const queries = queriesFromQuestion(question.question);
  return {
    async chat(messages: ChatMessage[]): Promise<ModelTurn> {
      const toolMessages = messages.filter((message) => message.role === "tool");
      const findCount = toolMessages.filter((message) => message.name === "find_nodes").length;
      if (findCount < queries.length) {
        return toolCall(`call_find_${findCount + 1}`, "find_nodes", {
          query: queries[findCount] ?? question.question,
        });
      }
      const found = collectNodes(toolMessages);
      const endpoints = uniqueNodes(queries.map((query) => pickNode(found, query)).filter(isNode));
      const neighborCall = toolMessages.find((message) => message.name === "neighbors");
      if (endpoints.length === 1 && !neighborCall) {
        return toolCall("call_neighbors", "neighbors", { nodeId: endpoints[0]!.id, direction: "in" });
      }
      const pathCalls = toolMessages.filter((message) => message.name === "find_paths");
      const foundPath = pathCalls.map((message) => pathFromTool(message.content)).find((path) => path.length > 0);
      if (foundPath) return { text: JSON.stringify({ path: foundPath }) };
      const pairs = pathPairs(endpoints, neighborCall);
      if (pathCalls.length < pairs.length) {
        const pair = pairs[pathCalls.length];
        if (!pair) return { text: JSON.stringify({ path: [] }) };
        return toolCall(`call_paths_${pathCalls.length + 1}`, "find_paths", {
          fromId: pair.fromId,
          toId: pair.toId,
          maxHops: 4,
        });
      }
      return { text: JSON.stringify({ path: [] }) };
    },
  };
}

function toolCall(id: string, name: string, args: Record<string, unknown>): ModelTurn {
  return { toolCalls: [{ id, name, arguments: args }] };
}

function queriesFromQuestion(question: string): string[] {
  const route = question.match(/\b(?:GET|POST|PUT|PATCH|DELETE)\s+[^\s?]+/);
  const host = question.match(/\b[a-z0-9.-]+\.[a-z]{2,}\b/i);
  const queries: string[] = [];
  if (/\bapi module\b/i.test(question)) queries.push("backend/app/api");
  if (/\broutes module\b/i.test(question) || /\bfrom the routes\b/i.test(question)) {
    queries.push("backend/app/api/routes");
  }
  if (/\bflaskr\b/i.test(question) || /\btutorial app\b/i.test(question)) queries.push("examples/tutorial/flaskr");
  if (/\bcelery\b/i.test(question) || /\bqueue named add\b/i.test(question) || /\bPOST \/tasks\/add\b/.test(question)) {
    queries.push("examples/celery/src/task_app");
  }
  if (/\broot module\b/i.test(question)) queries.push("module:.");
  if (/\bexamples\b/i.test(question) && !/\bflaskr\b/i.test(question)) queries.push("module:examples");
  if (/\bscripts\b/i.test(question)) queries.push("module:scripts");
  if (/\bjwt middleware\b/i.test(question)) queries.push("src/middleware/jwt");
  if (/\bsrc\b/i.test(question) && /\breach\b/i.test(question)) queries.push("module:src");
  if (/\bcore\b/i.test(question)) queries.push("backend/app/core");
  if (/\blib\b/i.test(question)) queries.push("module:lib");
  if (/\bclient module\b/i.test(question)) queries.push("src/client");
  if (/\btrie router\b/i.test(question)) queries.push("src/router/trie-router");
  if (/\brequest module\b/i.test(question)) queries.push("src/request");
  if (/\bsqlmodel\b/i.test(question)) queries.push("sqlmodel");
  if (/\bsqlite3\b/i.test(question) || /\bdatabase package\b/i.test(question)) queries.push("sqlite3");
  if (/\bqueue named add\b/i.test(question)) queries.push("queue:add");
  if (route) queries.push(route[0]);
  if (host) queries.push(host[0]);
  if (/\blogin route\b/i.test(question)) queries.push("POST /api/v1/login/access-token");
  const unique = [...new Set(queries.filter((query) => query.length > 0))];
  return unique.length > 0 ? unique : [question];
}

function collectNodes(toolMessages: ChatMessage[]): { id: string; label: string; kind: string }[] {
  const nodes: { id: string; label: string; kind: string }[] = [];
  for (const message of toolMessages) {
    if (message.name !== "find_nodes") continue;
    try {
      const parsed = JSON.parse(message.content) as unknown;
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed) {
        if (!item || typeof item !== "object") continue;
        const rec = item as { id?: unknown; label?: unknown; kind?: unknown };
        if (typeof rec.id === "string" && typeof rec.label === "string" && typeof rec.kind === "string") {
          nodes.push({ id: rec.id, label: rec.label, kind: rec.kind });
        }
      }
    } catch {
      continue;
    }
  }
  return nodes;
}

function isNode(
  node: { id: string; label: string; kind: string } | undefined,
): node is { id: string; label: string; kind: string } {
  return node !== undefined;
}

function uniqueNodes(nodes: { id: string; label: string; kind: string }[]): { id: string; label: string; kind: string }[] {
  const seen = new Set<string>();
  const out: { id: string; label: string; kind: string }[] = [];
  for (const node of nodes) {
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    out.push(node);
  }
  return out;
}

function pathPairs(
  endpoints: { id: string }[],
  neighborCall: ChatMessage | undefined,
): { fromId: string; toId: string }[] {
  if (endpoints.length >= 2) {
    const from = endpoints[0]!;
    const to = endpoints[endpoints.length - 1]!;
    return [
      { fromId: from.id, toId: to.id },
      { fromId: to.id, toId: from.id },
    ];
  }
  if (endpoints.length === 1 && neighborCall) {
    const neighbors = parseNodes(neighborCall.content);
    return neighbors.slice(0, 3).map((node) => ({ fromId: node.id, toId: endpoints[0]!.id }));
  }
  return [];
}

function parseNodes(content: string): { id: string; label: string; kind: string }[] {
  try {
    const parsed = JSON.parse(content) as unknown;
    if (!Array.isArray(parsed)) return [];
    const nodes: { id: string; label: string; kind: string }[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as { id?: unknown; label?: unknown; kind?: unknown };
      if (typeof rec.id === "string" && typeof rec.label === "string" && typeof rec.kind === "string") {
        nodes.push({ id: rec.id, label: rec.label, kind: rec.kind });
      }
    }
    return nodes;
  } catch {
    return [];
  }
}

function pickNode(
  nodes: { id: string; label: string; kind: string }[],
  query: string,
): { id: string; label: string; kind: string } | undefined {
  const needle = query.toLowerCase();
  const exact = nodes.find((node) => node.id.toLowerCase() === needle || node.label.toLowerCase() === needle);
  if (exact) return exact;
  const hits = nodes.filter((node) => `${node.id} ${node.label}`.toLowerCase().includes(needle));
  hits.sort((a, b) => a.id.length - b.id.length);
  return hits[0];
}

function pathFromTool(content: string): string[] {
  try {
    const parsed = JSON.parse(content) as { paths?: unknown };
    if (!Array.isArray(parsed.paths) || parsed.paths.length === 0) return [];
    const first = parsed.paths[0];
    if (!Array.isArray(first) || first.some((id) => typeof id !== "string")) return [];
    return first as string[];
  } catch {
    return [];
  }
}

export async function runEval(opts: {
  questions: EvalQuestion[];
  providerFor: (question: EvalQuestion) => TraceProvider;
  root?: string;
}): Promise<EvalReport> {
  const results: EvalReport["results"] = [];
  for (const question of opts.questions) {
    const graph = loadBundledGraphSync(question.repo, opts.root);
    const traced = await runTrace({
      provider: opts.providerFor(question),
      tools: graphTools(graph, {}),
      graph,
      question: question.question,
      maxTurns: 8,
    });
    const scored = scoreTrace(traced.verifiedPath, question.expectedPath);
    results.push({
      id: question.id,
      ok: scored.ok && !traced.error,
      kind: traced.error ? traced.error.kind : scored.kind,
      predicted: traced.verifiedPath,
    });
  }
  const passed = results.filter((item) => item.ok).length;
  return {
    total: results.length,
    passed,
    accuracy: results.length === 0 ? 0 : passed / results.length,
    results,
  };
}
