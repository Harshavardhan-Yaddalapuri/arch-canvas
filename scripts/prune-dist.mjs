import { readdirSync, rmSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const assets = join(process.cwd(), "dist", "assets");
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
];

for (const name of readdirSync(assets)) {
  const full = join(assets, name);
  if (!statSync(full).isFile()) continue;
  if (drop.some((pattern) => pattern.test(name))) {
    rmSync(full);
  }
}

gzipBundledSources(join(process.cwd(), "dist", "bundled"));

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
