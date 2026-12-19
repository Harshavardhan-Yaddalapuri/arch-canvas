import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { citationSpanValid } from "../src/citation.ts";
import { buildGraph } from "../src/graph.ts";
import { parseFiles } from "../src/parseFiles.ts";
import { stableStringify } from "../src/stable.ts";
import { tsconfigFromFiles } from "../src/tsconfig.ts";
import type { Graph, GraphMeta, Manifest, RepoLabels } from "../src/types.ts";

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, "bundled/manifest.json"), "utf8")) as Manifest;
const wasmDir = join(root, "public/wasm");

type RepoScore = {
  repo: string;
  precision: number;
  recall: number;
  citationValidity: number;
  determinism: boolean;
  labeled: number;
  predicted: number;
  truePositive: number;
  uniqueLabels: number;
  scopeSize: number;
};

const repos: RepoScore[] = [];
let citeOk = 0;
let citeTotal = 0;
let detOk = true;
let labelOk = true;

for (const repo of manifest.repos) {
  const graphPath = join(root, "bundled", repo.id, "graph.json");
  const labels = JSON.parse(readFileSync(join(root, "labels", `${repo.id}.json`), "utf8")) as RepoLabels;
  const raw = readFileSync(graphPath, "utf8");
  const graph = JSON.parse(raw) as Graph;

  const unique = new Set(labels.edges.map(edgeKey));
  if (unique.size !== labels.edges.length) {
    console.error(`${repo.id} has duplicate labeled edges`);
    labelOk = false;
  }
  if (unique.size < 40) {
    console.error(`${repo.id} has fewer than 40 unique labels`);
    labelOk = false;
  }

  const rebuilt = await reextract(repo.id, { owner: repo.owner, repo: repo.repo, sha: repo.sha });
  const determinism = raw === rebuilt;
  if (!determinism) detOk = false;

  const scope = new Set(labels.modules);
  const scored = graph.edges.filter((e) => inScope(e, scope));
  const predicted = new Set(scored.map(edgeKey));
  const labeled = new Set(labels.edges.filter((e) => inScope(e, scope)).map(edgeKey));
  let tp = 0;
  for (const key of predicted) {
    if (labeled.has(key)) tp += 1;
  }
  const precision = predicted.size === 0 ? 0 : tp / predicted.size;
  const recall = labeled.size === 0 ? 0 : tp / labeled.size;

  const cite = citationCheck(graph, repo.id);
  citeOk += cite.ok;
  citeTotal += cite.total;

  repos.push({
    repo: repo.id,
    precision,
    recall,
    citationValidity: cite.total === 0 ? 0 : cite.ok / cite.total,
    determinism,
    labeled: labeled.size,
    predicted: predicted.size,
    truePositive: tp,
    uniqueLabels: unique.size,
    scopeSize: labels.modules.length,
  });
}

const overallTp = repos.reduce((s, r) => s + r.truePositive, 0);
const overallPred = repos.reduce((s, r) => s + r.predicted, 0);
const overallLab = repos.reduce((s, r) => s + r.labeled, 0);
const citationValidity = citeTotal === 0 ? 0 : citeOk / citeTotal;

const latest = {
  repos,
  overall: {
    precision: overallPred === 0 ? 0 : overallTp / overallPred,
    recall: overallLab === 0 ? 0 : overallTp / overallLab,
    citationValidity,
    determinism: detOk,
  },
};

mkdirSync(join(root, "metrics"), { recursive: true });
writeFileSync(join(root, "metrics/latest.json"), stableStringify(latest));
console.log(stableStringify(latest));

if (citationValidity < 1) {
  console.error("citation validity < 100%");
  process.exit(1);
}
if (!detOk) {
  console.error("graph determinism mismatch");
  process.exit(1);
}
if (!labelOk) {
  console.error("label protocol failed");
  process.exit(1);
}

function edgeKey(edge: { from: string; to: string; kind: string }): string {
  return `${edge.from}|${edge.to}|${edge.kind}`;
}

function inScope(
  edge: { from: string; to: string },
  scope: Set<string>,
): boolean {
  return endpointInScope(edge.from, scope) && endpointInScope(edge.to, scope);
}

function endpointInScope(id: string, scope: Set<string>): boolean {
  if (scope.has(id)) return true;
  if (id.startsWith("module:")) return false;
  if (id.startsWith("package:")) return false;
  return true;
}

async function reextract(repoId: string, meta: GraphMeta): Promise<string> {
  const srcRoot = join(root, "bundled", repoId, "src");
  const files = shuffle(walk(srcRoot), 17);
  const facts = await parseFiles(files, wasmDir);
  const graph = buildGraph(facts, meta, tsconfigFromFiles(files));
  return stableStringify(graph);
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

function shuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let s = seed;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

function citationCheck(graph: Graph, repoId: string): { ok: number; total: number } {
  let ok = 0;
  let total = 0;
  for (const node of graph.nodes) {
    const kind = node.kind === "module" ? "definition" : node.kind;
    for (const span of node.evidence) {
      total += 1;
      if (spanValid(span, repoId, kind)) ok += 1;
    }
  }
  for (const edge of graph.edges) {
    for (const span of edge.evidence) {
      total += 1;
      if (spanValid(span, repoId, edge.kind)) ok += 1;
    }
  }
  return { ok, total };
}

function spanValid(
  span: { path: string; startLine: number; endLine: number; token: string },
  repoId: string,
  factKind: string,
): boolean {
  const file = join(root, "bundled", repoId, "src", span.path);
  if (!existsSync(file)) return false;
  const lines = readFileSync(file, "utf8").split(/\n/);
  return citationSpanValid(span, lines, factKind);
}
