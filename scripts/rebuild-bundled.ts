import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseFiles } from "../src/parseFiles.ts";
import { buildGraph } from "../src/graph.ts";
import { stableStringify } from "../src/stable.ts";
import { tsconfigFromFiles } from "../src/tsconfig.ts";
import type { GraphMeta, Manifest } from "../src/types.ts";

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, "bundled/manifest.json"), "utf8")) as Manifest;
const wasmDir = join(root, "public/wasm");

for (const repo of manifest.repos) {
  const srcRoot = join(root, "bundled", repo.id, "src");
  const files = walk(srcRoot);
  const facts = await parseFiles(files, wasmDir);
  const meta: GraphMeta = { owner: repo.owner, repo: repo.repo, sha: repo.sha };
  const graph = buildGraph(facts, meta, tsconfigFromFiles(files));
  writeFileSync(join(root, "bundled", repo.id, "graph.json"), stableStringify(graph));
  console.log("rebuilt", repo.id, graph.nodes.length, graph.edges.length, graph.meta.skipped?.length ?? 0);
}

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
