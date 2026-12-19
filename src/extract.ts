import type { FileFacts, Lang } from "./types.ts";
import { extractWithParser } from "./extract/run.ts";

export function extract(lang: Lang, path: string, source: string): FileFacts {
  return extractWithParser(lang, path, source);
}
