import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadBundledSources } from "../../src/rederive.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("bundled source loading", () => {
  it("loads plain source when the gzip copy is absent", async () => {
    const source = readFileSync(join(process.cwd(), "bundled/fastapi/src/backend/app/api/routes/login.py"), "utf8");
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/bundled/fastapi/files.json")) {
        return new Response(JSON.stringify(["backend/app/api/routes/login.py"]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/bundled/fastapi/src/backend/app/api/routes/login.py.gz")) {
        return new Response("missing", { status: 404 });
      }
      if (url.endsWith("/bundled/fastapi/src/backend/app/api/routes/login.py")) {
        return new Response(source, { status: 200, headers: { "content-type": "text/plain" } });
      }
      return new Response("missing", { status: 404 });
    }) as typeof fetch;

    const files = await loadBundledSources("fastapi");
    expect(files[0]?.source.split("\n")[0]).toBe("from datetime import timedelta");
  });
});
