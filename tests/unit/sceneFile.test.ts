import { describe, expect, it } from "vitest";
import { exportScene, importScene, SceneFileError } from "../../src/sceneFile.ts";
import type { Graph } from "../../src/types.ts";
import type { SceneElement } from "../../src/scene.ts";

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
  ],
  edges: [],
  errors: [],
};

const elements: SceneElement[] = [
  {
    id: "el-module:src",
    type: "rectangle",
    x: 10,
    y: 20,
    width: 200,
    height: 72,
    roughness: 1,
    strokeColor: "#1e1e1e",
    backgroundColor: "#ffffff",
    fillStyle: "hachure",
    label: { text: "src" },
    customData: { archId: "module:src", archRole: "node" },
  },
];

describe("scene file", () => {
  it("round-trips customData ids", () => {
    const json = exportScene({ elements, graph });
    const parsed = JSON.parse(json) as { type: string; elements: { customData?: { archId?: string } }[] };
    expect(parsed.type).toBe("excalidraw");
    const restored = importScene(json);
    expect(restored.elements[0]?.customData.archId).toBe("module:src");
    expect(restored.graph?.nodes[0]?.id).toBe("module:src");
    const withArrow = exportScene({
      elements: [
        ...elements,
        {
          id: "el-edge",
          type: "arrow",
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          roughness: 1,
          strokeColor: "#1e1e1e",
          backgroundColor: "transparent",
          fillStyle: "hachure",
          customData: { archId: "edge:writes:module:src->store:pg", archRole: "edge" },
          startId: "el-module:src",
          endId: "el-store:pg",
        },
      ],
      graph,
    });
    const arrow = importScene(withArrow).elements.find((el) => el.type === "arrow");
    expect(arrow?.startId).toBe("el-module:src");
    expect(arrow?.endId).toBe("el-store:pg");
  });

  it("never writes a seeded key", () => {
    const json = exportScene({
      elements,
      graph,
    });
    expect(json.includes("fixture-secret-seed")).toBe(false);
    expect(json.toLowerCase().includes("apikey")).toBe(false);
  });

  it("rejects malformed json with a typed error", () => {
    expect(() => importScene("{not json")).toThrow(SceneFileError);
  });

  it("rejects a hostile graph payload with a typed error", () => {
    expect(() =>
      importScene(JSON.stringify({ type: "excalidraw", elements: [], archCanvas: { graph: { nodes: "nope" } } })),
    ).toThrow(SceneFileError);
  });
});
