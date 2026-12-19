import { describe, expect, it } from "vitest";
import { graphTools } from "../../src/graphTools.ts";
import { runTrace } from "../../src/runTrace.ts";
import type { ChatMessage, ModelTurn, ToolSpec } from "../../src/traceTypes.ts";
import type { Graph } from "../../src/types.ts";

const graph: Graph = {
  meta: { owner: "acme", repo: "demo", sha: "abc" },
  nodes: [
    {
      id: "module:src",
      kind: "module",
      label: "src",
      files: ["src/a.ts"],
      evidence: [{ path: "src/a.ts", startLine: 1, endLine: 1, token: "src" }],
    },
    {
      id: "store:pg",
      kind: "store",
      label: "pg",
      files: ["src/a.ts"],
      evidence: [{ path: "src/a.ts", startLine: 2, endLine: 2, token: "pg" }],
    },
  ],
  edges: [
    {
      id: "edge:writes:module:src->store:pg",
      from: "module:src",
      to: "store:pg",
      kind: "writes",
      weight: 1,
      evidence: [{ path: "src/a.ts", startLine: 2, endLine: 2, token: "pg" }],
    },
  ],
  errors: [],
};

const tools = graphTools(graph, { "src/a.ts": "src\npg\n" });

function scripted(turns: ModelTurn[]) {
  let index = 0;
  return {
    async chat(_messages: ChatMessage[], _tools: ToolSpec[]): Promise<ModelTurn> {
      const turn = turns[index];
      index += 1;
      if (!turn) return { text: "{\"path\":[]}" };
      return turn;
    },
  };
}

describe("runTrace", () => {
  it("returns the verified path from a scripted provider", async () => {
    const result = await runTrace({
      provider: scripted([
        {
          toolCalls: [{ id: "1", name: "find_nodes", arguments: { query: "pg" } }],
        },
        { text: JSON.stringify({ path: ["edge:writes:module:src->store:pg"] }) },
      ]),
      tools,
      graph,
      question: "how does src reach pg?",
      maxTurns: 8,
    });
    expect(result.verifiedPath).toEqual(["edge:writes:module:src->store:pg"]);
    expect(result.unverified).toEqual([]);
    expect(result.error).toBeUndefined();
  });

  it("drops a hallucinated edge id", async () => {
    const result = await runTrace({
      provider: scripted([
        {
          text: JSON.stringify({
            path: ["edge:writes:module:src->store:pg", "edge:does-not-exist"],
          }),
        },
      ]),
      tools,
      graph,
      question: "trace",
      maxTurns: 8,
    });
    expect(result.verifiedPath).toEqual(["edge:writes:module:src->store:pg"]);
    expect(result.unverified).toEqual([{ edgeId: "edge:does-not-exist", reason: "unknown edge" }]);
  });

  it("lists an asserted hop with no graph edge as unverified", async () => {
    const result = await runTrace({
      provider: scripted([
        {
          text: JSON.stringify({
            path: ["edge:writes:module:src->store:pg"],
            unverified: [{ from: "route:POST /login", to: "store:pg" }],
          }),
        },
      ]),
      tools,
      graph,
      question: "trace",
      maxTurns: 8,
    });
    expect(result.verifiedPath).toEqual(["edge:writes:module:src->store:pg"]);
    expect(result.unverified).toEqual([
      { from: "route:POST /login", to: "store:pg", reason: "no graph edge" },
    ]);
  });

  it("stops at the turn cap", async () => {
    const result = await runTrace({
      provider: scripted(
        Array.from({ length: 10 }, () => ({
          toolCalls: [{ id: "1", name: "find_nodes", arguments: { query: "pg" } }],
        })),
      ),
      tools,
      graph,
      question: "trace",
      maxTurns: 3,
    });
    expect(result.error?.kind).toBe("turnCap");
    expect(result.turns).toBe(3);
  });

  it("honors cancel", async () => {
    const controller = new AbortController();
    const result = await runTrace({
      provider: {
        async chat() {
          controller.abort();
          return { toolCalls: [{ id: "1", name: "find_nodes", arguments: { query: "pg" } }] };
        },
      },
      tools,
      graph,
      question: "trace",
      maxTurns: 8,
      signal: controller.signal,
    });
    expect(result.error?.kind).toBe("cancelled");
  });

  it("maps a malformed tool call", async () => {
    const result = await runTrace({
      provider: scripted([{ toolCalls: [{ id: "1", name: "explode", arguments: {} }] }]),
      tools,
      graph,
      question: "trace",
      maxTurns: 8,
    });
    expect(result.error?.kind).toBe("malformedTool");
  });
});
