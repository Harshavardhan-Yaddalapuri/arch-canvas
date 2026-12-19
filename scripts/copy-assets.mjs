import { cpSync, mkdirSync, existsSync } from "node:fs";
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
];

for (const [from, to] of copies) {
  const src = join(root, from);
  if (!existsSync(src)) {
    throw new Error(`missing ${from}`);
  }
  cpSync(src, join(root, to));
}

cpSync(join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts"), join(pub, "fonts"), {
  recursive: true,
});

if (existsSync(join(root, "bundled"))) {
  cpSync(join(root, "bundled"), join(pub, "bundled"), { recursive: true });
}
