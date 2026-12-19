import { buildGraph } from "./graph.ts";
import { stableStringify } from "./stable.ts";
import { tsconfigFromFiles } from "./tsconfig.ts";
import { parseInWorker, startParserWorker } from "./workerClient.ts";
import type { BundledRepoId, Graph, GraphMeta, ManifestRepo } from "./types.ts";

export type RederiveResult = {
  graph: Graph;
  bytes: string;
  committedBytes: string;
  equal: boolean;
  parseMs: number;
};

export async function loadBundledSources(id: BundledRepoId): Promise<{ path: string; source: string }[]> {
  const res = await fetch(`/bundled/${id}/files.json`);
  if (!res.ok) throw new Error(`bundled file list missing: ${id}`);
  const paths = (await res.json()) as unknown;
  if (!Array.isArray(paths) || paths.some((p) => typeof p !== "string")) {
    throw new Error(`invalid file list: ${id}`);
  }
  const files: { path: string; source: string }[] = [];
  for (const path of paths as string[]) {
    const fileRes = await fetch(`/bundled/${id}/src/${path}`);
    if (!fileRes.ok) throw new Error(`bundled source missing: ${path}`);
    files.push({ path, source: await fileRes.text() });
  }
  return files;
}

export async function rederiveBundledGraph(repo: ManifestRepo): Promise<RederiveResult> {
  const files = await loadBundledSources(repo.id);
  const worker = startParserWorker();
  try {
    const start = performance.now();
    const facts = await parseInWorker(worker, files);
    const parseMs = performance.now() - start;
    const meta: GraphMeta = { owner: repo.owner, repo: repo.repo, sha: repo.sha };
    const graph = buildGraph(facts, meta, tsconfigFromFiles(files));
    const bytes = stableStringify(graph);
    const committed = await fetch(`/bundled/${repo.id}/graph.json`);
    if (!committed.ok) throw new Error(`bundled graph missing: ${repo.id}`);
    const committedBytes = await committed.text();
    return {
      graph,
      bytes,
      committedBytes,
      equal: bytes === committedBytes,
      parseMs,
    };
  } finally {
    worker.terminate();
  }
}
