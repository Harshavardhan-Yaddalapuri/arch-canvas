import { langFromPath } from "./lang.ts";
import { extract } from "./extract.ts";
import { initParser } from "./parser.ts";
import { setParseHandle } from "./extract/run.ts";
import type { FileFacts } from "./types.ts";

export async function parseFiles(
  files: { path: string; source: string }[],
  wasmDir: string,
): Promise<FileFacts[]> {
  const handle = await initParser(wasmDir);
  setParseHandle(handle);
  const out: FileFacts[] = [];
  for (const file of files) {
    const lang = langFromPath(file.path);
    if (!lang) continue;
    out.push(extract(lang, file.path, file.source));
  }
  return out;
}
