import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { handleWorkerMessage } from "../../src/worker/handle.ts";

function walk(dir: string, prefix = ""): { path: string; source: string }[] {
  const out: { path: string; source: string }[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...walk(full, rel));
    else out.push({ path: rel, source: readFileSync(full, "utf8") });
  }
  return out;
}

describe("worker protocol", () => {
  it("parses a fixture dir with real grammars and returns facts", async () => {
    const files = walk(join(process.cwd(), "fixtures/fx-express"));
    const response = await handleWorkerMessage(
      { type: "parse", files },
      join(process.cwd(), "public/wasm"),
    );
    expect(response.type).toBe("facts");
    if (response.type !== "facts") return;
    expect(response.files.length).toBeGreaterThan(0);
    const app = response.files.find((f) => f.path === "src/app.js");
    expect(app?.routes.some((r) => r.path === "/health")).toBe(true);
    expect(app?.stores.some((s) => s.name === "pg")).toBe(true);
    expect(app?.externals.some((e) => e.host === "api.stripe.com")).toBe(true);
  });

  it("returns a typed error when wasm dir is missing", async () => {
    const response = await handleWorkerMessage(
      { type: "parse", files: [{ path: "a.js", source: "const x = 1;" }] },
      join(process.cwd(), "missing-wasm"),
    );
    expect(response.type).toBe("error");
  });
});
