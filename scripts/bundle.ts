import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { bundleDir, collectSources } from "./bundle-lib.ts";
import { stableStringify } from "../src/stable.ts";
import type { Manifest } from "../src/types.ts";
import { readFileSync } from "node:fs";

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, "bundled/manifest.json"), "utf8")) as Manifest;
const wasmDir = join(root, "public/wasm");
const cache = join("/tmp", "arch-canvas-bundle");
mkdirSync(cache, { recursive: true });

for (const repo of manifest.repos) {
  const cloneDir = join(cache, repo.id);
  if (existsSync(cloneDir)) rmSync(cloneDir, { recursive: true, force: true });
  execFileSync("git", ["clone", "--filter=blob:none", "--no-checkout", `https://github.com/${repo.owner}/${repo.repo}.git`, cloneDir], {
    stdio: "inherit",
  });
  execFileSync("git", ["-C", cloneDir, "fetch", "--depth", "1", "origin", repo.sha], { stdio: "inherit" });
  execFileSync("git", ["-C", cloneDir, "checkout", repo.sha], { stdio: "inherit" });

  const graph = await bundleDir({
    root: cloneDir,
    owner: repo.owner,
    repo: repo.repo,
    sha: repo.sha,
    wasmDir,
  });

  const outDir = join(root, "bundled", repo.id);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, "src"), { recursive: true });
  writeFileSync(join(outDir, "graph.json"), stableStringify(graph));
  for (const file of collectSources(cloneDir)) {
    const dest = join(outDir, "src", file.path);
    mkdirSync(dest.slice(0, dest.lastIndexOf("/")), { recursive: true });
    writeFileSync(dest, file.source);
  }
}

cpSync(join(root, "bundled"), join(root, "public", "bundled"), { recursive: true });
console.log("bundled", manifest.repos.map((r) => r.id).join(", "));
