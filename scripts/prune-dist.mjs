import { readdirSync, rmSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const dist = join(process.cwd(), "dist");
const assets = join(dist, "assets");
const drop = [
  /^[a-z]{2}-[A-Z]{2}-/,
  /Diagram/,
  /^diagram-/,
  /^mermaid/,
  /^cytoscape/,
  /^katex/,
  /^dagre/,
  /^cose-bilkent/,
  /^swimlanes/,
  /^kanban-/,
  /^mindmap-/,
  /^timeline-/,
  /^elk\.bundled/,
  /^mermaid-parser/,
  /^dist-/,
  /^pica-/,
  /^image-blob-reduce/,
  /^d3-scale/,
];

for (const name of readdirSync(assets)) {
  const full = join(assets, name);
  if (!statSync(full).isFile()) continue;
  if (drop.some((pattern) => pattern.test(name)) || isHashedSharedChunk(name, full)) {
    rmSync(full);
  }
}

function isHashedSharedChunk(name, full) {
  return /^chunk-[A-Z0-9]{8}-.+\.js$/.test(name) && statSync(full).size > 1_000_000;
}

gzipBundledSources(join(dist, "bundled"));
writeFileSync(join(dist, "vercel.json"), readFileSync(join(process.cwd(), "vercel.json")));

function gzipBundledSources(dir) {
  if (!statSync(dir, { throwIfNoEntry: false })) return;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      gzipBundledSources(full);
      continue;
    }
    if (name === "graph.json" || name === "files.json" || name === "manifest.json" || name.endsWith(".gz")) {
      continue;
    }
    writeFileSync(`${full}.gz`, gzipSync(readFileSync(full)));
    rmSync(full);
  }
}
