import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createRepoCache } from "../../src/cache.ts";
import { createLoader } from "../../src/loader.ts";
import { parseRepoUrl } from "../../src/parseRepoUrl.ts";
import { layoutGraph } from "../../src/layout.ts";
import { graphToScene } from "../../src/scene.ts";
import type { Graph } from "../../src/types.ts";

const sha1 = "0123456789abcdef0123456789abcdef01234567";
const sha2 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function recordingFetch(state: {
  sha: string;
  calls: string[];
  tree?: unknown[];
  hang?: boolean;
  fileBody?: string;
}): typeof fetch {
  return async (input) => {
    const url = String(input);
    state.calls.push(url);
    if (state.hang) await new Promise(() => {});
    if (url.startsWith("https://api.github.com/")) {
      if (url.includes("/commits")) {
        if (url.includes("per_page=")) return json([{ sha: state.sha }]);
        return json({ sha: state.sha });
      }
      if (url.includes("/git/trees/")) {
        return json({
          sha: state.sha,
          truncated: false,
          tree: state.tree ?? [
            { path: "src/app.js", type: "blob", size: 20 },
            { path: "src/huge.js", type: "blob", size: 1_000_001 },
          ],
        });
      }
    }
    if (url.includes("cdn.jsdelivr.net") || url.includes("raw.githubusercontent.com")) {
      return new Response(state.fileBody ?? "export const n = 1;\n", { status: 200 });
    }
    return new Response("no", { status: 404 });
  };
}

describe("C2 defect reproductions", () => {
  it("keeps the trimmed file list on a cache hit", async () => {
    const cache = createRepoCache(new IDBFactory());
    const calls: string[] = [];
    const loader = createLoader({
      fetch: recordingFetch({ sha: sha1, calls }),
      cache,
      now: () => 1,
    });
    const first = await loader.load("acme", "demo", "main");
    expect(first.trimmed.some((item) => item.path === "src/huge.js")).toBe(true);
    const second = await loader.load("acme", "demo", "main");
    expect(second.fromCache).toBe(true);
    expect(second.trimmed.some((item) => item.path === "src/huge.js")).toBe(true);
  });

  it("re-resolves a moved branch instead of serving the cached SHA forever", async () => {
    const cache = createRepoCache(new IDBFactory());
    const calls: string[] = [];
    const state = { sha: sha1, calls };
    const loader = createLoader({
      fetch: recordingFetch(state),
      cache,
      now: () => 1,
    });
    const first = await loader.load("acme", "demo", "main");
    expect(first.sha).toBe(sha1);
    state.sha = sha2;
    const second = await loader.load("acme", "demo", "main");
    expect(second.sha).toBe(sha2);
  });

  it("fails a hung GitHub request instead of waiting forever", async () => {
    const cache = createRepoCache(new IDBFactory());
    const loader = createLoader({
      fetch: recordingFetch({ sha: sha1, calls: [], hang: true }),
      cache,
      now: () => 1,
    });
    const outcome = await Promise.race([
      loader.load("acme", "demo", "main").then(
        () => "resolved",
        () => "rejected",
      ),
      new Promise<string>((resolve) => setTimeout(() => resolve("pending"), 16_000)),
    ]);
    expect(outcome).toBe("rejected");
  }, 20_000);

  it("still draws when IndexedDB put throws QuotaExceededError", async () => {
    const cache = createRepoCache(new IDBFactory());
    cache.put = async () => {
      throw new DOMException("quota", "QuotaExceededError");
    };
    const loader = createLoader({
      fetch: recordingFetch({ sha: sha1, calls: [] }),
      cache,
      now: () => 1,
    });
    const loaded = await loader.load("acme", "demo", "main");
    expect(loaded.files.map((file) => file.path)).toEqual(["src/app.js"]);
  });

  it("skips a huge file even when the GitHub tree omits size", async () => {
    const huge = "x".repeat(1_000_050);
    const loader = createLoader({
      fetch: recordingFetch({
        sha: sha1,
        calls: [],
        tree: [{ path: "src/huge.js", type: "blob" }],
        fileBody: huge,
      }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    const loaded = await loader.load("acme", "demo", "main");
    expect(loaded.files.some((file) => file.path === "src/huge.js")).toBe(false);
    expect(loaded.trimmed.some((item) => item.path === "src/huge.js")).toBe(true);
  });

  it("does not double-encode a /tree ref that contains a space", async () => {
    const parsed = parseRepoUrl("https://github.com/acme/demo/tree/feat ure");
    expect(parsed).toEqual({ owner: "acme", repo: "demo", ref: "feat ure" });
    const calls: string[] = [];
    const loader = createLoader({
      fetch: recordingFetch({ sha: sha1, calls }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    if ("error" in parsed) throw new Error("parse failed");
    await loader.load(parsed.owner, parsed.repo, parsed.ref);
    const commit = calls.find((url) => url.includes("/commits/"));
    expect(commit).toBe("https://api.github.com/repos/acme/demo/commits/feat%20ure");
  });

  it("restores a manual node move after collapse then expand", async () => {
    const graph: Graph = {
      meta: { owner: "acme", repo: "demo", sha: sha1 },
      nodes: [
        {
          id: "module:src/a",
          kind: "module",
          label: "src/a",
          files: ["src/a.ts"],
          evidence: [{ path: "src/a.ts", startLine: 1, endLine: 1, token: "x" }],
        },
      ],
      edges: [],
      errors: [],
    };
    const expanded = await layoutGraph(graph, new Set());
    const collapsed = await layoutGraph(graph, new Set(["src"]));
    const first = graphToScene(graph, expanded);
    const moved = first.map((el) =>
      el.customData.archId === "module:src/a" ? { ...el, x: 777, y: 888 } : el,
    );
    const afterCollapse = graphToScene(graph, collapsed, moved);
    const afterExpand = graphToScene(graph, expanded, afterCollapse);
    const node = afterExpand.find((el) => el.customData.archId === "module:src/a");
    expect(node?.x).toBe(777);
    expect(node?.y).toBe(888);
  });
});
