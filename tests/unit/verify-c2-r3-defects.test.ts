import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createRepoCache } from "../../src/cache.ts";
import { createLoader } from "../../src/loader.ts";
import { groupIds, layoutGraph } from "../../src/layout.ts";
import { graphToScene } from "../../src/scene.ts";
import type { Graph } from "../../src/types.ts";

const sha = "0123456789abcdef0123456789abcdef01234567";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("C2.2 round-3 defect reproductions", () => {
  it("lists skipped-directory source files in the trimmed notice", async () => {
    const loader = createLoader({
      fetch: async (input) => {
        const url = String(input);
        if (url.includes("/commits")) return json({ sha });
        if (url.includes("/git/trees/")) {
          return json({
            sha,
            truncated: false,
            tree: [
              { path: "src/app.js", type: "blob", size: 20 },
              { path: "tests/hidden.js", type: "blob", size: 20 },
              { path: "docs/guide.js", type: "blob", size: 20 },
            ],
          });
        }
        if (url.includes("cdn.jsdelivr.net") || url.includes("raw.githubusercontent.com")) {
          return new Response("export const n = 1;\n", { status: 200 });
        }
        return new Response("no", { status: 404 });
      },
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    const loaded = await loader.load("acme", "demo", "main");
    expect(loaded.files.map((file) => file.path)).toEqual(["src/app.js"]);
    expect(loaded.trimmed.map((item) => item.path).sort()).toEqual(["docs/guide.js", "tests/hidden.js"]);
  });

  it("does not draw a self-loop arrow when a collapsed group imports itself", async () => {
    const graph = JSON.parse(
      readFileSync(join(process.cwd(), "public/bundled/fastapi/graph.json"), "utf8"),
    ) as Graph;
    const collapsed = new Set(groupIds(graph));
    const layout = await layoutGraph(graph, collapsed);
    const scene = graphToScene(graph, layout);
    const selfLoops = scene.filter(
      (el) => el.type === "arrow" && typeof el.startId === "string" && el.startId === el.endId,
    );
    expect(selfLoops.map((el) => el.customData.archId)).toEqual([]);
  });

  it("does not overlap newly expanded modules with kept nodes", async () => {
    const graph = JSON.parse(
      readFileSync(join(process.cwd(), "public/bundled/fastapi/graph.json"), "utf8"),
    ) as Graph;
    const groups = groupIds(graph);
    const collapsed = await layoutGraph(graph, new Set(groups));
    const expanded = await layoutGraph(graph, new Set(groups.filter((group) => group !== "backend")));
    const first = graphToScene(graph, collapsed);
    const after = graphToScene(graph, expanded, first);
    const nodes = after.filter((el) => el.type === "rectangle" && !el.customData.archId.startsWith("frame:"));
    const overlaps: string[] = [];
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        const ix = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
        const iy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
        if (ix > 8 && iy > 8) overlaps.push(`${a.customData.archId} x ${b.customData.archId}`);
      }
    }
    expect(overlaps).toEqual([]);
  });
});
