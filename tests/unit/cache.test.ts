import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createRepoCache, CACHE_MAX_BYTES } from "../../src/cache.ts";
import { createLoader } from "../../src/loader.ts";

const sha = "0123456789abcdef0123456789abcdef01234567";

describe("createRepoCache", () => {
  it("round-trips a snapshot by owner/repo@sha", async () => {
    const cache = createRepoCache(new IDBFactory());
    await cache.put({
      owner: "acme",
      repo: "demo",
      sha,
      ref: "main",
      tree: [{ path: "src/a.ts", size: 4 }],
      files: { "src/a.ts": "abcd" },
      graph: null,
      bytes: 4,
      accessedAt: 1,
    });
    const hit = await cache.get("acme", "demo", sha);
    expect(hit?.files["src/a.ts"]).toBe("abcd");
    expect(await cache.getRef("acme", "demo", "main")).toBe(sha);
  });

  it("evicts least recently used snapshots when over the byte budget", async () => {
    const cache = createRepoCache(new IDBFactory(), { maxBytes: 20 });
    await cache.put({
      owner: "acme",
      repo: "old",
      sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      tree: [],
      files: { "a.ts": "1234567890" },
      graph: null,
      bytes: 10,
      accessedAt: 1,
    });
    await cache.put({
      owner: "acme",
      repo: "new",
      sha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      tree: [],
      files: { "b.ts": "1234567890" },
      graph: null,
      bytes: 10,
      accessedAt: 2,
    });
    await cache.put({
      owner: "acme",
      repo: "newer",
      sha: "cccccccccccccccccccccccccccccccccccccccc",
      tree: [],
      files: { "c.ts": "1234567890" },
      graph: null,
      bytes: 10,
      accessedAt: 3,
    });
    await cache.evict();
    expect(await cache.get("acme", "old", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBeUndefined();
    expect(await cache.get("acme", "newer", "cccccccccccccccccccccccccccccccccccccccc")).toBeDefined();
    expect(CACHE_MAX_BYTES).toBeGreaterThan(0);
  });

  it("clears every snapshot", async () => {
    const cache = createRepoCache(new IDBFactory());
    await cache.put({
      owner: "acme",
      repo: "demo",
      sha,
      tree: [],
      files: { "a.ts": "x" },
      graph: null,
      bytes: 1,
      accessedAt: 1,
    });
    await cache.clear();
    expect(await cache.get("acme", "demo", sha)).toBeUndefined();
  });
});

describe("loader cache", () => {
  it("makes 0 network calls on the second open of the same repo@sha", async () => {
    const cache = createRepoCache(new IDBFactory());
    let calls = 0;
    const fetchImpl: typeof fetch = async (input) => {
      calls += 1;
      const url = String(input);
      if (url.includes("/commits/")) {
        return json({ sha });
      }
      if (url.includes("/git/trees/")) {
        return json({
          sha,
          truncated: false,
          tree: [{ path: "src/app.js", type: "blob", size: 20 }],
        });
      }
      if (url.includes("cdn.jsdelivr.net") || url.includes("raw.githubusercontent.com")) {
        return new Response("export const n = 1;\n", { status: 200 });
      }
      return new Response("no", { status: 404 });
    };
    const loader = createLoader({ fetch: fetchImpl, cache, now: () => 1 });
    await loader.load("acme", "demo", sha);
    const firstCalls = calls;
    expect(firstCalls).toBeGreaterThan(0);
    calls = 0;
    await loader.load("acme", "demo", sha);
    expect(calls).toBe(0);
  });
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}
