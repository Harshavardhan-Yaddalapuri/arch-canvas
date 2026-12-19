import { describe, expect, it } from "vitest";
import { createProvider } from "../../src/provider.ts";
import { graphTools } from "../../src/graphTools.ts";
import { runTrace } from "../../src/runTrace.ts";
import { validatePath } from "../../src/validatePath.ts";
import { mockProviderFor, loadEvalQuestions } from "../../scripts/traceEvalLib.ts";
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
    {
      id: "route:POST /login",
      kind: "route",
      label: "POST /login",
      files: ["src/a.ts"],
      evidence: [{ path: "src/a.ts", startLine: 3, endLine: 3, token: "/login" }],
    },
  ],
  edges: [
    {
      id: "edge:handles:module:src->route:POST /login",
      from: "module:src",
      to: "route:POST /login",
      kind: "handles",
      weight: 1,
      evidence: [{ path: "src/a.ts", startLine: 3, endLine: 3, token: "/login" }],
    },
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

describe("verify-c3 defects", () => {
  it("Anthropic follow-up puts every tool_result in the single user turn after tool_use", async () => {
    const bodies: unknown[] = [];
    let calls = 0;
    const provider = createProvider("anthropic", {
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        calls += 1;
        if (calls === 1) {
          return new Response(
            JSON.stringify({
              content: [
                { type: "tool_use", id: "t1", name: "find_nodes", input: { query: "src" } },
                { type: "tool_use", id: "t2", name: "find_nodes", input: { query: "pg" } },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            content: [{ type: "text", text: JSON.stringify({ path: ["edge:writes:module:src->store:pg"] }) }],
          }),
          { status: 200 },
        );
      },
      apiKey: "fixture-token",
      model: "claude-3-5-haiku-latest",
    });
    await runTrace({
      provider,
      tools: graphTools(graph, { "src/a.ts": "src\npg\nlogin\n" }),
      graph,
      question: "trace",
      maxTurns: 8,
    });
    const followUp = bodies[1] as { messages: { role: string; content: unknown }[] };
    const afterToolUse = followUp.messages.slice(
      followUp.messages.findIndex((message) => message.role === "assistant") + 1,
    );
    expect(afterToolUse).toHaveLength(1);
    expect(afterToolUse[0]?.role).toBe("user");
    const content = afterToolUse[0]?.content;
    expect(Array.isArray(content)).toBe(true);
    const ids = (content as { tool_use_id?: string }[]).map((block) => block.tool_use_id);
    expect(ids).toEqual(["t1", "t2"]);
  });

  it("find_paths returns quickly when the destination is unreachable on a cyclic graph", () => {
    const nodes = Array.from({ length: 6 }, (_, i) => ({
      id: `n${i}`,
      kind: "module" as const,
      label: `n${i}`,
      files: ["a.ts"],
      evidence: [{ path: "a.ts", startLine: 1, endLine: 1, token: "n" }],
    }));
    nodes.push({
      id: "sink",
      kind: "module" as const,
      label: "sink",
      files: ["a.ts"],
      evidence: [{ path: "a.ts", startLine: 1, endLine: 1, token: "n" }],
    });
    const edges = [];
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 6; j += 1) {
        if (i === j) continue;
        edges.push({
          id: `e${i}-${j}`,
          from: `n${i}`,
          to: `n${j}`,
          kind: "imports" as const,
          weight: 1,
          evidence: [{ path: "a.ts", startLine: 1, endLine: 1, token: "n" }],
        });
      }
    }
    const cyclic: Graph = {
      meta: { owner: "acme", repo: "cycle", sha: "abc" },
      nodes,
      edges,
      errors: [],
    };
    const tools = graphTools(cyclic, {});
    const started = Date.now();
    const result = tools.find_paths({ fromId: "n0", toId: "sink", maxHops: 8 });
    expect(Date.now() - started).toBeLessThan(500);
    expect(result).toEqual({ paths: [] });
  }, 120000);

  it("validatePath rejects a verified hop list that is not a connected walk", () => {
    const result = validatePath(graph, [
      "edge:handles:module:src->route:POST /login",
      "edge:writes:module:src->store:pg",
    ]);
    expect(result.verifiedPath).toEqual(["edge:handles:module:src->route:POST /login"]);
    expect(result.unverified.length).toBeGreaterThan(0);
  });

  it("mock eval provider does not echo the labeled expectedPath", async () => {
    const question = loadEvalQuestions()[0];
    expect(question).toBeDefined();
    const turn = await mockProviderFor(question!).chat(
      [{ role: "user", content: question!.question }],
      [{ name: "find_nodes", description: "Find nodes", parameters: { type: "object" } }],
    );
    expect(turn.text).not.toBe(JSON.stringify({ path: question!.expectedPath }));
  });
});
