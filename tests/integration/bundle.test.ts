import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bundleDir } from "../../scripts/bundle-lib.ts";
import { stableStringify } from "../../src/stable.ts";

describe("bundle fixture", () => {
  it("writes the expected graph JSON for a tiny fixture repo", async () => {
    const graph = await bundleDir({
      root: join(process.cwd(), "fixtures/fx-express"),
      owner: "fixture",
      repo: "fx-express",
      sha: "fixture",
      wasmDir: join(process.cwd(), "public/wasm"),
    });
    const expected = readFileSync(join(process.cwd(), "fixtures/fx-express.graph.json"), "utf8");
    expect(stableStringify(graph)).toBe(expected);
  });
});
