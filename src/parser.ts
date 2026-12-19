import { Language, Parser, type Node, type Tree } from "web-tree-sitter";
import type { Lang } from "./types.ts";

export type ParseHandle = {
  parse: (lang: Lang, source: string) => Tree;
};

let initPromise: Promise<void> | null = null;
let loadedDir: string | null = null;
const languages = new Map<Lang, Language>();

export async function initParser(wasmDir: string): Promise<ParseHandle> {
  if (!initPromise) {
    initPromise = Parser.init({
      locateFile(scriptName: string) {
        return joinWasm(wasmDir, scriptName);
      },
    });
  }
  await initPromise;

  const files: Record<Lang, string> = {
    ts: "tree-sitter-typescript.wasm",
    tsx: "tree-sitter-tsx.wasm",
    js: "tree-sitter-javascript.wasm",
    python: "tree-sitter-python.wasm",
  };

  if (loadedDir !== wasmDir) {
    languages.clear();
    loadedDir = wasmDir;
  }
  for (const lang of Object.keys(files) as Lang[]) {
    if (!languages.has(lang)) {
      languages.set(lang, await Language.load(joinWasm(wasmDir, files[lang])));
    }
  }

  const parser = new Parser();
  return {
    parse(lang: Lang, source: string): Tree {
      const language = languages.get(lang);
      if (!language) {
        throw new Error(`grammar not loaded: ${lang}`);
      }
      parser.setLanguage(language);
      const tree = parser.parse(source);
      if (!tree) {
        throw new Error("parse returned null");
      }
      return tree;
    },
  };
}

export function walk(node: Node, visit: (n: Node) => void): void {
  visit(node);
  for (const child of node.namedChildren) {
    walk(child, visit);
  }
}

export function lineSpan(node: Node): { startLine: number; endLine: number } {
  return {
    startLine: node.startPosition.row + 1,
    endLine: node.endPosition.row + 1,
  };
}

function joinWasm(dir: string, file: string): string {
  if (dir.endsWith("/")) return `${dir}${file}`;
  return `${dir}/${file}`;
}
