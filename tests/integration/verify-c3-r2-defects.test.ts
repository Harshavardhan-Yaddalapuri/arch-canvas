import { execSync } from "node:child_process";
import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const dist = join(root, "dist");

function distBytes(dir: string): number {
  let total = 0;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) total += distBytes(full);
    else total += st.size;
  }
  return total;
}

describe("verify-c3-r2 dist prune", () => {
  it("keeps dist under 10 MB when pnpm build inherits NODE_ENV=test", () => {
    rmSync(dist, { recursive: true, force: true });
    execSync("pnpm build", {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: "test" },
    });
    expect(distBytes(dist)).toBeLessThan(10_000_000);
  }, 60000);
});
