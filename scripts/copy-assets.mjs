import { cpSync, mkdirSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(root, "public");
mkdirSync(join(pub, "wasm"), { recursive: true });
mkdirSync(join(pub, "fonts"), { recursive: true });

const copies = [
  ["node_modules/web-tree-sitter/web-tree-sitter.wasm", "public/wasm/web-tree-sitter.wasm"],
  ["node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm", "public/wasm/tree-sitter-javascript.wasm"],
  ["node_modules/tree-sitter-python/tree-sitter-python.wasm", "public/wasm/tree-sitter-python.wasm"],
  ["node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm", "public/wasm/tree-sitter-typescript.wasm"],
  ["node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm", "public/wasm/tree-sitter-tsx.wasm"],
  ["node_modules/elkjs/lib/elk-worker.min.js", "public/elk-worker.min.js"],
];

for (const [from, to] of copies) {
  const src = join(root, from);
  if (!existsSync(src)) {
    throw new Error(`missing ${from}`);
  }
  cpSync(src, join(root, to));
}

rmSync(join(pub, "fonts"), { recursive: true, force: true });
mkdirSync(join(pub, "fonts"), { recursive: true });
const fontSrc = join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts");
for (const name of ["Excalifont", "Virgil"]) {
  cpSync(join(fontSrc, name), join(pub, "fonts", name), { recursive: true });
}

if (existsSync(join(root, "bundled"))) {
  cpSync(join(root, "bundled"), join(pub, "bundled"), { recursive: true });
  writeBundledFileLists(join(root, "bundled"), join(pub, "bundled"));
}

function writeBundledFileLists(fromRoot, toRoot) {
  const manifestPath = join(fromRoot, "manifest.json");
  if (!existsSync(manifestPath)) return;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const repo of manifest.repos ?? []) {
    const srcRoot = join(fromRoot, repo.id, "src");
    if (!existsSync(srcRoot)) continue;
    const files = listFiles(srcRoot).sort();
    writeFileSync(join(toRoot, repo.id, "files.json"), `${JSON.stringify(files, null, 2)}\n`);
  }
}

function listFiles(dir, prefix = "") {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...listFiles(full, rel));
    else out.push(rel);
  }
  return out;
}
