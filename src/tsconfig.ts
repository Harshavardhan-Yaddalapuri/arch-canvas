import { parseJsonc } from "./jsonc.ts";
import type { TsConfig } from "./graph.ts";

export function tsconfigFromFiles(
  files: { path: string; source: string }[],
): TsConfig | undefined {
  const candidates = ["tsconfig.json", "frontend/tsconfig.json", "jsconfig.json", "frontend/jsconfig.json"];
  for (const rel of candidates) {
    const file = files.find((f) => f.path === rel);
    if (!file) continue;
    try {
      const raw = parseJsonc(file.source) as {
        compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> };
      };
      const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : ".";
      const paths = raw.compilerOptions?.paths;
      if (!paths) continue;
      const rewritten: Record<string, string[]> = {};
      for (const key of Object.keys(paths)) {
        rewritten[key] = (paths[key] ?? []).map((p) => {
          const cleaned = p.replace(/^\.\//, "");
          return dir === "." ? cleaned : `${dir}/${cleaned}`;
        });
      }
      return { compilerOptions: { baseUrl: ".", paths: rewritten } };
    } catch {
      continue;
    }
  }
  return undefined;
}
