import { isSourcePath } from "./lang.ts";

export const MAX_FILE_BYTES = 1_000_000;
export const MAX_REPO_BYTES = 12_000_000;
export const MAX_SOURCE_FILES = 800;
export const FETCH_CONCURRENCY = 8;

export function skipDirName(name: string): boolean {
  return (
    name === "node_modules" ||
    name === ".git" ||
    name === "dist" ||
    name === "coverage" ||
    name === "docs" ||
    name === "test" ||
    name === "tests" ||
    name === "benchmarks" ||
    name === "runtime-tests" ||
    name === "perf-measures" ||
    name === "build" ||
    name === "__pycache__" ||
    name === ".agents" ||
    name.startsWith(".")
  );
}

export function keepCollectedFile(path: string, size: number): boolean {
  if (size > MAX_FILE_BYTES) return false;
  if (path.endsWith(".test.ts") || path.endsWith(".test.tsx") || path.endsWith(".spec.ts")) return false;
  if (path.includes("/tests/") || path.startsWith("tests/")) return false;
  const parts = path.split("/");
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (skipDirName(parts[i] as string)) return false;
  }
  return isSourcePath(path) || path.endsWith("tsconfig.json") || path.endsWith("package.json");
}

export function pathHasSkippedDir(path: string): boolean {
  const parts = path.split("/");
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (skipDirName(parts[i] as string)) return true;
  }
  return false;
}
