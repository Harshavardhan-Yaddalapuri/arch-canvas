import { parseFiles } from "../src/parseFiles.ts";
import { buildGraph } from "../src/graph.ts";
import { keepCollectedFile, skipDirName } from "../src/collect.ts";
import { tsconfigFromFiles } from "../src/tsconfig.ts";
import type { Graph, GraphMeta } from "../src/types.ts";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export async function bundleDir(opts: {
  root: string;
  owner: string;
  repo: string;
  sha: string;
  wasmDir: string;
}): Promise<Graph> {
  const files = collectSources(opts.root);
  const facts = await parseFiles(files, opts.wasmDir);
  const meta: GraphMeta = { owner: opts.owner, repo: opts.repo, sha: opts.sha };
  return buildGraph(facts, meta, tsconfigFromFiles(files));
}

export function collectSources(root: string, prefix = ""): { path: string; source: string }[] {
  const out: { path: string; source: string }[] = [];
  for (const name of readdirSync(root).sort()) {
    if (skipDirName(name)) continue;
    const full = join(root, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      out.push(...collectSources(full, rel));
      continue;
    }
    if (!keepCollectedFile(rel, st.size)) continue;
    const source = readFileSync(full, "utf8");
    if (source.trim() === "") continue;
    out.push({ path: rel, source });
  }
  return out;
}

