import { langFromPath } from "./lang.ts";
import { extract } from "./extract.ts";
import { initParser } from "./parser.ts";
import { setParseHandle } from "./extract/run.ts";
import { applyMountPrefixes } from "./prefixes.ts";
import type { FileFacts, Lang } from "./types.ts";

export async function parseFiles(
  files: { path: string; source: string }[],
  wasmDir: string,
): Promise<FileFacts[]> {
  const langs = languagesPresent(files);
  const handle = await initParser(wasmDir, langs);
  setParseHandle(handle);
  const out: FileFacts[] = [];
  for (const file of files) {
    const lang = langFromPath(file.path);
    if (!lang) continue;
    out.push(extract(lang, file.path, file.source));
  }
  return applyMountPrefixes(out, files);
}

function languagesPresent(files: { path: string }[]): Lang[] {
  const langs = new Set<Lang>();
  for (const file of files) {
    const lang = langFromPath(file.path);
    if (!lang) continue;
    langs.add(lang);
    if (lang === "ts") langs.add("tsx");
  }
  return [...langs];
}
