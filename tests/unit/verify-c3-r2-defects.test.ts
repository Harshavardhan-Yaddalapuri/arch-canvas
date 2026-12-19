import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { loadBundledSources } from "../../src/rederive.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("verify-c3-r2 defects", () => {
  it("does not treat an HTML 200 fallback as bundled source when a gzip copy exists", async () => {
    const source = "from fastapi import APIRouter\n";
    const gz = gzipSync(Buffer.from(source, "utf8"));
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/bundled/fastapi/files.json")) {
        return new Response(JSON.stringify(["backend/app/api/routes/login.py"]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/bundled/fastapi/src/backend/app/api/routes/login.py")) {
        return new Response("<!doctype html><html lang=\"en\"><body>spa fallback</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      if (url.endsWith("/bundled/fastapi/src/backend/app/api/routes/login.py.gz")) {
        return new Response(gz, { status: 200 });
      }
      return new Response("missing", { status: 404 });
    }) as typeof fetch;

    const files = await loadBundledSources("fastapi");
    expect(files).toHaveLength(1);
    expect(files[0]?.source).toBe(source);
    expect(files[0]?.source.includes("<!doctype html>")).toBe(false);
  });
});
