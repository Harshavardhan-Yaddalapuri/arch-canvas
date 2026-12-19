import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { validatePath } from "../../src/validatePath.ts";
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
    {
      id: "edge:reads:module:src->store:pg",
      from: "module:src",
      to: "store:pg",
      kind: "reads",
      weight: 1,
      evidence: [],
    },
  ],
  errors: [],
};

describe("validatePath", () => {
  it("drops unknown ids and keeps order of verified edges", () => {
    const result = validatePath(graph, [
      "edge:writes:module:src->store:pg",
      "edge:hallucinated",
      "edge:reads:module:src->store:pg",
    ]);
    expect(result.verifiedPath).toEqual(["edge:writes:module:src->store:pg"]);
    expect(result.unverified.map((hop) => hop.edgeId)).toEqual([
      "edge:hallucinated",
      "edge:reads:module:src->store:pg",
    ]);
  });

  it("keeps a connected evidenced walk", () => {
    const connected: Graph = {
      ...graph,
      nodes: [
        ...graph.nodes,
        {
          id: "route:POST /login",
          kind: "route",
          label: "POST /login",
          files: ["src/a.ts"],
          evidence: [{ path: "src/a.ts", startLine: 3, endLine: 3, token: "/login" }],
        },
      ],
      edges: [
        ...graph.edges,
        {
          id: "edge:handles:module:src->route:POST /login",
          from: "module:src",
          to: "route:POST /login",
          kind: "handles",
          weight: 1,
          evidence: [{ path: "src/a.ts", startLine: 3, endLine: 3, token: "/login" }],
        },
      ],
    };
    const result = validatePath(connected, [
      "edge:handles:module:src->route:POST /login",
    ]);
    expect(result.verifiedPath).toEqual(["edge:handles:module:src->route:POST /login"]);
  });

  it("always returns a subset of graph edges and keeps relative order", () => {
    const ids = graph.edges.map((edge) => edge.id);
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.constantFrom(...ids), fc.string()), { maxLength: 12 }), (edgeIds) => {
        const result = validatePath(graph, edgeIds);
        const graphIds = new Set(ids);
        for (const id of result.verifiedPath) {
          expect(graphIds.has(id)).toBe(true);
        }
        const positions = result.verifiedPath.map((id) => edgeIds.indexOf(id));
        const sorted = [...positions].sort((a, b) => a - b);
        expect(positions).toEqual(sorted);
      }),
    );
  });
});
