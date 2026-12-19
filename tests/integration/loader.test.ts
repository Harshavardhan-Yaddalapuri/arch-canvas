import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { createRepoCache } from "../../src/cache.ts";
import { createLoader, LoaderError } from "../../src/loader.ts";

const root = join(process.cwd(), "fixtures/loader");
const sha = "0123456789abcdef0123456789abcdef01234567";
const appSource = readFileSync(join(root, "src-app.js"), "utf8");

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(root, name), "utf8"));
}

type Call = { url: string; status: number };

function recordedFetch(opts: {
  commitStatus?: number;
  tree?: unknown;
  treeStatus?: number;
  jsdelivrStatus?: number;
  reset?: string;
  calls: Call[];
}): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.startsWith("https://api.github.com/")) {
      if (url.includes("/commits")) {
        const status = opts.commitStatus ?? 200;
        opts.calls.push({ url, status });
        if (status !== 200) {
          return new Response("missing", {
            status,
            headers: opts.reset ? { "x-ratelimit-reset": opts.reset, "x-ratelimit-remaining": "0" } : {},
          });
        }
        const commit = fixture("happy-commit.json");
        return json(url.includes("per_page=") ? [commit] : commit);
      }
      if (url.includes("/git/trees/")) {
        const status = opts.treeStatus ?? 200;
        opts.calls.push({ url, status });
        if (status !== 200) {
          return new Response("no", { status });
        }
        return json(opts.tree ?? fixture("happy-tree.json"));
      }
    }
    if (url.includes("cdn.jsdelivr.net")) {
      const status = opts.jsdelivrStatus ?? 200;
      opts.calls.push({ url, status });
      if (status !== 200) return new Response("no", { status });
      return new Response(appSource, { status: 200 });
    }
    if (url.includes("raw.githubusercontent.com")) {
      opts.calls.push({ url, status: 200 });
      return new Response(appSource, { status: 200 });
    }
    opts.calls.push({ url, status: 404 });
    return new Response("no", { status: 404 });
  };
}

describe("createLoader recorded responses", () => {
  it("loads a repo with at most 2 api.github.com calls", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    const progress: string[] = [];
    const loaded = await loader.load("acme", "demo", "main", (p) => {
      progress.push(`${p.phase}:${p.done}/${p.total}`);
    });
    const api = calls.filter((c) => c.url.startsWith("https://api.github.com/"));
    expect(api.length).toBeLessThanOrEqual(2);
    expect(api.length).toBe(2);
    expect(loaded.sha).toBe(sha);
    expect(loaded.files.map((f) => f.path)).toEqual(["src/app.js"]);
    expect(loaded.trimmed.some((t) => t.path === "src/huge.js")).toBe(true);
    expect(progress.some((p) => p.startsWith("fetch:"))).toBe(true);
  });

  it("rejects a truncated tree", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls, tree: fixture("truncated-tree.json") }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    await expect(loader.load("acme", "demo", "main")).rejects.toMatchObject({
      kind: "truncated",
    });
  });

  it("maps 404 to a missing or private error", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls, commitStatus: 404 }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    await expect(loader.load("acme", "missing", "main")).rejects.toBeInstanceOf(LoaderError);
    await expect(loader.load("acme", "missing", "main")).rejects.toMatchObject({ kind: "missing" });
  });

  it("maps rate-limit 403 to reset time", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls, commitStatus: 403, reset: "1700000000" }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    await expect(loader.load("acme", "demo", "main")).rejects.toMatchObject({
      kind: "rateLimited",
      resetAt: 1700000000,
    });
  });

  it("falls back to raw.githubusercontent.com when jsDelivr fails", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls, jsdelivrStatus: 500 }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    const loaded = await loader.load("acme", "demo", "main");
    expect(loaded.files[0]?.source).toContain("export const n");
    expect(calls.some((c) => c.url.includes("raw.githubusercontent.com"))).toBe(true);
  });

  it("uses 2 GitHub calls for a default-branch load", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    await loader.load("acme", "demo");
    const api = calls.filter((c) => c.url.startsWith("https://api.github.com/"));
    expect(api).toHaveLength(2);
    expect(api[0]?.url).toContain("/commits?per_page=1");
  });

  it("skips the commits call for a full SHA and uses 1 GitHub call", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    await loader.load("acme", "demo", sha);
    const api = calls.filter((c) => c.url.startsWith("https://api.github.com/"));
    expect(api).toHaveLength(1);
    expect(api[0]?.url).toContain("/git/trees/");
    expect(calls.some((c) => c.url.includes("/commits"))).toBe(false);
  });

  it("maps HTTP 429 to rateLimited", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls, commitStatus: 429, reset: "1700000000" }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    await expect(loader.load("acme", "demo", "main")).rejects.toMatchObject({ kind: "rateLimited" });
  });

  it("rejects a repo over the source file cap", async () => {
    const calls: Call[] = [];
    const tree = Array.from({ length: 801 }, (_, i) => ({
      path: `src/f${i}.js`,
      type: "blob",
      size: 10,
    }));
    const loader = createLoader({
      fetch: recordedFetch({ calls, tree: { sha, truncated: false, tree } }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    await expect(loader.load("acme", "demo", "main")).rejects.toMatchObject({ kind: "oversized" });
  });

  it("skips an oversized file and records a notice", async () => {
    const calls: Call[] = [];
    const loader = createLoader({
      fetch: recordedFetch({ calls }),
      cache: createRepoCache(new IDBFactory()),
      now: () => 1,
    });
    const loaded = await loader.load("acme", "demo", "main");
    expect(loaded.files.some((f) => f.path === "src/huge.js")).toBe(false);
    expect(loaded.trimmed).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "src/huge.js", reason: "file-size" })]),
    );
  });
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}
