import type { Lang } from "./types.ts";

export function langFromPath(path: string): Lang | null {
  if (path.endsWith(".py")) return "python";
  if (path.endsWith(".tsx")) return "tsx";
  if (path.endsWith(".ts")) return "ts";
  if (path.endsWith(".jsx") || path.endsWith(".js") || path.endsWith(".mjs") || path.endsWith(".cjs")) {
    return "js";
  }
  return null;
}

export function isSourcePath(path: string): boolean {
  return langFromPath(path) !== null;
}
