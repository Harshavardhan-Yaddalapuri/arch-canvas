import { applyMountPrefixes } from "./prefixes.ts";
import { buildGraph } from "./graph.ts";
import { tsconfigFromFiles } from "./tsconfig.ts";
import { parseInWorker, startParserWorker } from "./workerClient.ts";
import type { RepoCache } from "./cache.ts";
import type { LoadedRepo, LoadProgress } from "./loader.ts";
import type { Graph, GraphMeta } from "./types.ts";

export async function graphFromLoaded(
  loaded: LoadedRepo,
  cache: RepoCache,
  onProgress?: (progress: LoadProgress) => void,
): Promise<Graph> {
  if (isGraph(loaded.graph)) {
    onProgress?.({ phase: "parse", done: loaded.files.length, total: loaded.files.length });
    return loaded.graph;
  }
  onProgress?.({ phase: "parse", done: 0, total: loaded.files.length });
  const worker = parserWorker();
  const facts = await parseInWorker(worker, loaded.files, (done, total) => {
    onProgress?.({ phase: "parse", done, total });
  });
  const prefixed = applyMountPrefixes(facts, loaded.files);
  const skipped = loaded.trimmed.map((item) => item.path);
  const meta: GraphMeta = {
    owner: loaded.owner,
    repo: loaded.repo,
    sha: loaded.sha,
    skipped,
  };
  const graph = buildGraph(prefixed, meta, tsconfigFromFiles(loaded.files));
  const bytes = loaded.files.reduce((sum, file) => sum + new TextEncoder().encode(file.source).length, 0);
  const files: Record<string, string> = {};
  for (const file of loaded.files) files[file.path] = file.source;
  try {
    await cache.put({
      owner: loaded.owner,
      repo: loaded.repo,
      sha: loaded.sha,
      ref: loaded.ref,
      tree: loaded.files.map((file) => ({ path: file.path, size: new TextEncoder().encode(file.source).length })),
      files,
      graph,
      trimmed: loaded.trimmed,
      bytes,
      accessedAt: Date.now(),
    });
  } catch {
    loaded.cacheNotice = "cache write failed";
  }
  return graph;
}

let sharedParser: Worker | null = null;

function parserWorker(): Worker {
  if (!sharedParser) sharedParser = startParserWorker();
  return sharedParser;
}

function isGraph(value: unknown): value is Graph {
  if (!value || typeof value !== "object") return false;
  const rec = value as { meta?: unknown; nodes?: unknown; edges?: unknown; errors?: unknown };
  return Array.isArray(rec.nodes) && Array.isArray(rec.edges) && Array.isArray(rec.errors);
}
