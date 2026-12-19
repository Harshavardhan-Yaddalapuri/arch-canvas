import { describe, expect, it } from "vitest";
import { keepCollectedFile, skipDirName, MAX_FILE_BYTES } from "../../src/collect.ts";
import { collectSources } from "../../scripts/bundle-lib.ts";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

describe("shared collector", () => {
  it("skips the same directory names the bundle script skips", () => {
    for (const name of [
      "node_modules",
      ".git",
      "dist",
      "coverage",
      "docs",
      "test",
      "tests",
      "benchmarks",
      "runtime-tests",
      "perf-measures",
      "build",
      "__pycache__",
      ".agents",
      ".hidden",
    ]) {
      expect(skipDirName(name)).toBe(true);
    }
    expect(skipDirName("src")).toBe(false);
  });

  it("keeps TS/JS/Python source, tsconfig, and package.json under the file cap", () => {
    expect(keepCollectedFile("src/a.ts", 12)).toBe(true);
    expect(keepCollectedFile("src/a.tsx", 12)).toBe(true);
    expect(keepCollectedFile("src/a.js", 12)).toBe(true);
    expect(keepCollectedFile("app.py", 12)).toBe(true);
    expect(keepCollectedFile("tsconfig.json", 12)).toBe(true);
    expect(keepCollectedFile("package.json", 12)).toBe(true);
    expect(keepCollectedFile("README.md", 12)).toBe(false);
    expect(keepCollectedFile("src/a.test.ts", 12)).toBe(false);
    expect(keepCollectedFile("src/a.spec.ts", 12)).toBe(false);
    expect(keepCollectedFile("pkg/tests/a.ts", 12)).toBe(false);
    expect(keepCollectedFile("src/a.ts", MAX_FILE_BYTES + 1)).toBe(false);
  });

  it("bundle collectSources uses the shared keep rules", () => {
    const root = join(process.cwd(), ".scratch/collect-fixture");
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, "docs"), { recursive: true });
    mkdirSync(join(root, "tests"), { recursive: true });
    writeFileSync(join(root, "src/app.js"), "export const n = 1;\n");
    writeFileSync(join(root, "docs/readme.md"), "nope\n");
    writeFileSync(join(root, "tests/app.test.ts"), "test\n");
    writeFileSync(join(root, "README.md"), "nope\n");
    const files = collectSources(root).map((f) => f.path);
    expect(files).toEqual(["src/app.js"]);
    rmSync(root, { recursive: true, force: true });
  });
});
