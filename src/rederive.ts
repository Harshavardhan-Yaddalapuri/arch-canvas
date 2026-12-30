import { buildGraph } from "./graph.ts";
import { applyMountPrefixes } from "./prefixes.ts";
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
    files.push({ path, source: await loadBundledSource(id, path) });
  }
  return files;
}

export async function loadBundledSource(id: BundledRepoId, path: string): Promise<string> {
  const gz = await fetch(`/bundled/${id}/src/${path}.gz`);
  if (gz.ok) {
    const bytes = new Uint8Array(await gz.arrayBuffer());
    if (isGzip(bytes)) return gunzip(bytes);
    const decoded = new TextDecoder().decode(bytes);
    if (!isHtmlFallback(decoded, gz.headers.get("content-type"))) return decoded;
  }
  const plain = await fetch(`/bundled/${id}/src/${path}`);
  if (!plain.ok) throw new Error(`bundled source missing: ${path}`);
  const text = await plain.text();
  if (isHtmlFallback(text, plain.headers.get("content-type"))) {
    throw new Error(`bundled source missing: ${path}`);
  }
  return text;
}

function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function isHtmlFallback(text: string, contentType: string | null): boolean {
  if (contentType?.toLowerCase().includes("text/html")) return true;
  const head = text.trimStart().slice(0, 32).toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

async function gunzip(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const body = new Response(copy).body;
  if (!body) throw new Error("bundled source missing");
  const stream = body.pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

export async function rederiveBundledGraph(repo: ManifestRepo): Promise<RederiveResult> {
  const files = await loadBundledSources(repo.id);
  const worker = startParserWorker();
  try {
    const start = performance.now();
    const facts = await parseInWorker(worker, files);
    const parseMs = performance.now() - start;
    const meta: GraphMeta = { owner: repo.owner, repo: repo.repo, sha: repo.sha };
    const graph = buildGraph(applyMountPrefixes(facts, files), meta, tsconfigFromFiles(files));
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
