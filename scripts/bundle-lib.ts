import { parseFiles } from "../src/parseFiles.ts";
import { buildGraph } from "../src/graph.ts";
import { isSourcePath } from "../src/lang.ts";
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
  return buildGraph(facts, meta, loadTsConfig(opts.root));
}

function loadTsConfig(root: string): { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | undefined {
  for (const rel of ["tsconfig.json", "frontend/tsconfig.json"]) {
    const full = join(root, rel);
    try {
      const raw = JSON.parse(readFileSync(full, "utf8")) as {
        compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
      };
      const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : ".";
      const paths = raw.compilerOptions?.paths;
      if (!paths) continue;
      const rewritten: Record<string, string[]> = {};
      for (const key of Object.keys(paths)) {
        rewritten[key] = (paths[key] ?? []).map((p) => {
          const cleaned = p.replace(/^\.\//, "");
          return dir === "." ? cleaned : `${dir}/${cleaned}`;
        });
      }
      return { compilerOptions: { baseUrl: ".", paths: rewritten } };
    } catch {
      continue;
    }
  }
  return undefined;
}

export function collectSources(root: string, prefix = ""): { path: string; source: string }[] {
  const out: { path: string; source: string }[] = [];
  for (const name of readdirSync(root).sort()) {
    if (skipName(name)) continue;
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
    if (!keepFile(rel, st.size)) continue;
    const source = readFileSync(full, "utf8");
    if (source.trim() === "") continue;
    out.push({ path: rel, source });
  }
  return out;
}

function skipName(name: string): boolean {
  return (
    name === "node_modules" ||
    name === ".git" ||
    name === "dist" ||
    name === "coverage" ||
    name === "docs" ||
    name === "test" ||
    name === "tests" ||
    name === "benchmarks" ||
    name === "runtime-tests" ||
    name === "perf-measures" ||
    name === "build" ||
    name === "__pycache__" ||
    name === ".agents" ||
    name.startsWith(".")
  );
}

function keepFile(path: string, size: number): boolean {
  if (size > 1_000_000) return false;
  if (path.endsWith(".test.ts") || path.endsWith(".test.tsx") || path.endsWith(".spec.ts")) return false;
  if (path.includes("/tests/") || path.startsWith("tests/")) return false;
  return isSourcePath(path) || path.endsWith("tsconfig.json") || path.endsWith("package.json");
}
