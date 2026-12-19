import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createRepoCache } from "../../src/cache.ts";
import { createLoader, LoaderError } from "../../src/loader.ts";
import { parseRepoUrl } from "../../src/parseRepoUrl.ts";
import { layoutGraph } from "../../src/layout.ts";
import { graphToScene, rememberPositions } from "../../src/scene.ts";
import type { Graph } from "../../src/types.ts";

const sha = "0123456789abcdef0123456789abcdef01234567";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("C2.1 round-2 defect reproductions", () => {
  it("does not reuse another repo's node positions when previous is an empty list", async () => {
    const first: Graph = {
      meta: { owner: "acme", repo: "one", sha },
      nodes: [
        {
          id: "module:src",
          kind: "module",
          label: "src",
          files: ["src/a.ts"],
          evidence: [{ path: "src/a.ts", startLine: 1, endLine: 1, token: "x" }],
        },
      ],
      edges: [],
      errors: [],
    };
    const second: Graph = {
      meta: { owner: "acme", repo: "two", sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
      nodes: [
        {
          id: "module:src",
          kind: "module",
          label: "src",
          files: ["src/b.ts"],
          evidence: [{ path: "src/b.ts", startLine: 1, endLine: 1, token: "y" }],
        },
      ],
      edges: [],
      errors: [],
    };
    const layout1 = await layoutGraph(first, new Set());
    const scene1 = graphToScene(first, layout1);
    rememberPositions(scene1.map((el) => (el.customData.archId === "module:src" ? { ...el, x: 777, y: 888 } : el)));
    const layout2 = await layoutGraph(second, new Set());
    const scene2 = graphToScene(second, layout2, []);
    const node = scene2.find((el) => el.customData.archId === "module:src");
    expect(node?.x).toBe(layout2.nodes["module:src"]?.x);
    expect(node?.y).toBe(layout2.nodes["module:src"]?.y);
  });

  it("rejects a repo over the byte cap when the GitHub tree omits size", async () => {
    const body = "x".repeat(900_000);
    const tree = Array.from({ length: 14 }, (_, i) => ({ path: `src/f${i}.js`, type: "blob" }));
    const loader = createLoader({
      fetch: async (input) => {
        const url = String(input);
        if (url.includes("/commits")) return json({ sha });
        if (url.includes("/git/trees/")) return json({ sha, truncated: false, tree });
        if (url.includes("cdn.jsdelivr.net") || url.includes("raw.githubusercontent.com")) {
          return new Response(body, { status: 200 });
        }
        return new Response("no", { status: 404 });
      },
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    await expect(loader.load("acme", "demo", "main")).rejects.toMatchObject({ kind: "oversized" });
  });

  it("keeps arrows attached to a kept node after expand", async () => {
    const graph: Graph = {
      meta: { owner: "acme", repo: "demo", sha },
      nodes: [
        {
          id: "module:src/a",
          kind: "module",
          label: "src/a",
          files: ["src/a.ts"],
          evidence: [{ path: "src/a.ts", startLine: 1, endLine: 1, token: "x" }],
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
          id: "edge:writes:module:src/a->store:pg",
          from: "module:src/a",
          to: "store:pg",
          kind: "writes",
          weight: 1,
          evidence: [{ path: "src/a.ts", startLine: 2, endLine: 2, token: "pg" }],
        },
      ],
      errors: [],
    };
    const collapsed = await layoutGraph(graph, new Set(["src"]));
    const expanded = await layoutGraph(graph, new Set());
    const first = graphToScene(graph, collapsed);
    const moved = first.map((el) => (el.customData.archId === "store:pg" ? { ...el, x: 40, y: 40 } : el));
    const after = graphToScene(graph, expanded, moved);
    const store = after.find((el) => el.customData.archId === "store:pg");
    const arrow = after.find((el) => el.customData.archId === "edge:writes:module:src/a->store:pg");
    expect(store?.x).toBe(40);
    expect(store?.y).toBe(40);
    expect(arrow).toBeDefined();
    const endX = (arrow?.x ?? 0) + (arrow?.width ?? 0);
    const endY = (arrow?.y ?? 0) + (arrow?.height ?? 0);
    const storeLeft = store?.x ?? 0;
    const storeTop = store?.y ?? 0;
    const storeRight = storeLeft + (store?.width ?? 0);
    const storeBottom = storeTop + (store?.height ?? 0);
    const attached =
      endX >= storeLeft - 8 &&
      endX <= storeRight + 8 &&
      endY >= storeTop - 8 &&
      endY <= storeBottom + 8;
    expect(attached).toBe(true);
  });

  it("returns invalid for a malformed percent-encoded /tree ref", () => {
    expect(parseRepoUrl("https://github.com/acme/demo/tree/%E0%A4%A")).toEqual({ error: "invalid" });
  });

  it("falls back to raw.githubusercontent.com when jsDelivr hangs past the timeout", async () => {
    const calls: string[] = [];
    const loader = createLoader({
      fetch: async (input, init) => {
        const url = String(input);
        calls.push(url);
        if (url.includes("/commits")) return json({ sha });
        if (url.includes("/git/trees/")) {
          return json({ sha, truncated: false, tree: [{ path: "src/app.js", type: "blob", size: 20 }] });
        }
        if (url.includes("cdn.jsdelivr.net")) {
          await new Promise((_, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
            });
          });
        }
        if (url.includes("raw.githubusercontent.com")) {
          return new Response("export const n = 1;\n", { status: 200 });
        }
        return new Response("no", { status: 404 });
      },
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
      timeoutMs: 150,
    });
    const loaded = await loader.load("acme", "demo", "main");
    expect(loaded.files[0]?.source).toContain("export const n");
    expect(calls.some((url) => url.includes("raw.githubusercontent.com"))).toBe(true);
    expect(LoaderError).toBeDefined();
  });
});
