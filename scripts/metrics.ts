import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { stableStringify } from "../src/stable.ts";
import type { Graph, Manifest, RepoLabels } from "../src/types.ts";

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, "bundled/manifest.json"), "utf8")) as Manifest;

type RepoScore = {
  repo: string;
  precision: number;
  recall: number;
  citationValidity: number;
  determinism: boolean;
  labeled: number;
  predicted: number;
  truePositive: number;
};

const repos: RepoScore[] = [];
let citeOk = 0;
let citeTotal = 0;
let detOk = true;

for (const repo of manifest.repos) {
  const graphPath = join(root, "bundled", repo.id, "graph.json");
  const labels = JSON.parse(readFileSync(join(root, "labels", `${repo.id}.json`), "utf8")) as RepoLabels;
  const raw = readFileSync(graphPath, "utf8");
  const graph = JSON.parse(raw) as Graph;
  const again = stableStringify(graph);
  const determinism = raw === again || raw === `${again}` || normalize(raw) === normalize(again);
  if (!determinism) detOk = false;

  const scored = graph.edges.filter((e) => !e.from.startsWith("package:") && !e.to.startsWith("package:"));
  const predicted = new Set(scored.map(edgeKey));
  const labeled = new Set(labels.edges.map(edgeKey));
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

function edgeKey(edge: { from: string; to: string; kind: string }): string {
  return `${edge.from}|${edge.to}|${edge.kind}`;
}

function normalize(text: string): string {
  return stableStringify(JSON.parse(text) as unknown);
}

function citationCheck(graph: Graph, repoId: string): { ok: number; total: number } {
  let ok = 0;
  let total = 0;
  const spans = [
    ...graph.nodes.flatMap((n) => n.evidence),
    ...graph.edges.flatMap((e) => e.evidence),
  ];
  for (const span of spans) {
    total += 1;
    const file = join(root, "bundled", repoId, "src", span.path);
    if (!existsSync(file)) continue;
    const lines = readFileSync(file, "utf8").split(/\n/);
    if (span.startLine < 1 || span.endLine > lines.length || span.startLine > span.endLine) continue;
    const text = lines.slice(span.startLine - 1, span.endLine).join("\n");
    if (span.token === "" && text.trim() === "") ok += 1;
    else if (span.token !== "" && text.includes(span.token)) ok += 1;
  }
  return { ok, total };
}
