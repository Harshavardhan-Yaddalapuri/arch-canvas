import {
  FETCH_CONCURRENCY,
  MAX_FILE_BYTES,
  MAX_REPO_BYTES,
  MAX_SOURCE_FILES,
  keepCollectedFile,
  pathHasSkippedDir,
} from "./collect.ts";
import type { RepoCache } from "./cache.ts";
import { cmp } from "./stable.ts";

export type LoadProgress = {
  phase: "resolve" | "tree" | "fetch" | "parse" | "layout";
  done: number;
  total: number;
};

export type TrimmedFile = {
  path: string;
  reason: "file-size" | "filtered" | "empty";
};

export type LoadedRepo = {
  owner: string;
  repo: string;
  ref: string;
  sha: string;
  files: { path: string; source: string }[];
  trimmed: TrimmedFile[];
  fromCache: boolean;
  graph: unknown;
  stale?: boolean;
  cacheNotice?: string;
  emptySource?: boolean;
};

export type LoaderErrorKind =
  | "missing"
  | "rateLimited"
  | "truncated"
  | "oversized"
  | "network"
  | "timeout"
  | "empty"
  | "aborted";

export class LoaderError extends Error {
  readonly kind: LoaderErrorKind;
  readonly resetAt?: number;

  constructor(kind: LoaderErrorKind, message: string, resetAt?: number) {
    super(message);
    this.name = "LoaderError";
    this.kind = kind;
    this.resetAt = resetAt;
  }
}

export const FETCH_TIMEOUT_MS = 15_000;

export type LoaderDeps = {
  fetch: typeof fetch;
  cache: RepoCache;
  now: () => number;
  signal?: AbortSignal;
  timeoutMs?: number;
};

type TreeEntry = { path: string; type?: string; size?: number };

export function createLoader(deps: LoaderDeps) {
  return {
    load(
      owner: string,
      repo: string,
      ref?: string,
      onProgress?: (progress: LoadProgress) => void,
    ): Promise<LoadedRepo> {
      return loadRepo(deps, owner, repo, ref, onProgress);
    },
  };
}

async function loadRepo(
  deps: LoaderDeps,
  owner: string,
  repo: string,
  ref: string | undefined,
  onProgress?: (progress: LoadProgress) => void,
): Promise<LoadedRepo> {
  const cacheRef = ref ?? "HEAD";
  const shaInput = ref && isSha(ref) ? ref.toLowerCase() : null;
  let stale = false;
  let sha: string;
  if (shaInput) {
    sha = shaInput;
  } else {
    onProgress?.({ phase: "resolve", done: 0, total: 1 });
    try {
      sha = await resolveSha(deps, owner, repo, ref);
    } catch (err) {
      const cachedSha = await safeGetRef(deps, owner, repo, cacheRef);
      if (
        cachedSha &&
        err instanceof LoaderError &&
        (err.kind === "network" || err.kind === "timeout" || err.kind === "rateLimited")
      ) {
        sha = cachedSha;
        stale = true;
      } else {
        throw err;
      }
    }
    onProgress?.({ phase: "resolve", done: 1, total: 1 });
  }

  const afterSha = await safeGet(deps, owner, repo, sha);
  if (afterSha) {
    const files = filesFromCache(afterSha.files);
    onProgress?.({ phase: "fetch", done: files.length, total: files.length });
    return {
      owner,
      repo,
      ref: cacheRef,
      sha,
      files,
      trimmed: asTrimmed(afterSha.trimmed),
      fromCache: true,
      graph: afterSha.graph,
      stale,
      emptySource: files.length === 0,
    };
  }

  onProgress?.({ phase: "tree", done: 0, total: 1 });
  const tree = await fetchTree(deps, owner, repo, sha);
  onProgress?.({ phase: "tree", done: 1, total: 1 });

  const selected = selectFiles(tree);
  if (selected.kept.length > MAX_SOURCE_FILES || selected.bytes > MAX_REPO_BYTES) {
    throw new LoaderError("oversized", "repository exceeds the source size cap");
  }

  const files: { path: string; source: string }[] = [];
  const trimmed = [...selected.trimmed];
  let done = 0;
  let fetchedBytes = 0;
  let overCap = false;
  onProgress?.({ phase: "fetch", done, total: selected.kept.length });
  await mapPool(selected.kept, FETCH_CONCURRENCY, async (entry) => {
    if (overCap) return;
    const source = await fetchFile(deps, owner, repo, sha, entry.path);
    const size = utf8Bytes(source);
    if (size > MAX_FILE_BYTES) {
      trimmed.push({ path: entry.path, reason: "file-size" });
    } else if (source.trim() === "") {
      trimmed.push({ path: entry.path, reason: "empty" });
    } else {
      fetchedBytes += size;
      if (fetchedBytes > MAX_REPO_BYTES) {
        overCap = true;
        throw new LoaderError("oversized", "repository exceeds the source size cap");
      }
      files.push({ path: entry.path, source });
    }
    done += 1;
    onProgress?.({ phase: "fetch", done, total: selected.kept.length });
  });
  files.sort((a, b) => cmp(a.path, b.path));
  trimmed.sort((a, b) => cmp(a.path, b.path));

  const fileMap: Record<string, string> = {};
  let bytes = 0;
  for (const file of files) {
    fileMap[file.path] = file.source;
    bytes += utf8Bytes(file.source);
  }
  let cacheNotice: string | undefined;
  try {
    await deps.cache.put({
      owner,
      repo,
      sha,
      ref: cacheRef,
      tree: tree
        .filter((entry) => entry.type === "blob" || entry.size !== undefined)
        .map((entry) => ({ path: entry.path, size: entry.size ?? 0 })),
      files: fileMap,
      graph: null,
      trimmed,
      bytes,
      accessedAt: deps.now(),
    });
  } catch {
    cacheNotice = "cache write failed";
  }

  return {
    owner,
    repo,
    ref: cacheRef,
    sha,
    files,
    trimmed,
    fromCache: false,
    graph: null,
    stale,
    cacheNotice,
    emptySource: files.length === 0,
  };
}

async function safeGet(deps: LoaderDeps, owner: string, repo: string, sha: string) {
  try {
    return await deps.cache.get(owner, repo, sha);
  } catch {
    return undefined;
  }
}

async function safeGetRef(deps: LoaderDeps, owner: string, repo: string, ref: string) {
  try {
    return await deps.cache.getRef(owner, repo, ref);
  } catch {
    return undefined;
  }
}

function asTrimmed(value: { path: string; reason: string }[] | undefined): TrimmedFile[] {
  if (!value) return [];
  const out: TrimmedFile[] = [];
  for (const item of value) {
    if (item.reason === "file-size" || item.reason === "filtered" || item.reason === "empty") {
      out.push({ path: item.path, reason: item.reason });
    }
  }
  return out;
}

function filesFromCache(files: Record<string, string>): { path: string; source: string }[] {
  return Object.keys(files)
    .sort(cmp)
    .map((path) => ({ path, source: files[path] as string }));
}

async function resolveSha(
  deps: LoaderDeps,
  owner: string,
  repo: string,
  ref: string | undefined,
): Promise<string> {
  const url = ref
    ? `https://api.github.com/repos/${owner}/${repo}/commits/${encodeRef(ref)}`
    : `https://api.github.com/repos/${owner}/${repo}/commits?per_page=1`;
  const res = await githubFetch(deps, url);
  const body: unknown = await res.json();
  if (!ref) {
    if (!Array.isArray(body) || body.length === 0) {
      throw new LoaderError("missing", "repository has no commits");
    }
    const first = body[0];
    if (!isRecord(first) || typeof first.sha !== "string") {
      throw new LoaderError("network", "commit list was not valid JSON");
    }
    return first.sha;
  }
  if (!isRecord(body) || typeof body.sha !== "string") {
    throw new LoaderError("network", "commit response was not valid JSON");
  }
  return body.sha;
}

async function fetchTree(
  deps: LoaderDeps,
  owner: string,
  repo: string,
  sha: string,
): Promise<TreeEntry[]> {
  const url = `https://api.github.com/repos/${owner}/${repo}/git/trees/${sha}?recursive=1`;
  const res = await githubFetch(deps, url);
  const body: unknown = await res.json();
  if (!isRecord(body) || !Array.isArray(body.tree)) {
    throw new LoaderError("network", "tree response was not valid JSON");
  }
  if (body.truncated === true) {
    throw new LoaderError("truncated", "GitHub truncated the file tree");
  }
  const out: TreeEntry[] = [];
  for (const item of body.tree) {
    if (!isRecord(item) || typeof item.path !== "string") continue;
    out.push({
      path: item.path,
      type: typeof item.type === "string" ? item.type : undefined,
      size: typeof item.size === "number" ? item.size : undefined,
    });
  }
  return out;
}

async function githubFetch(deps: LoaderDeps, url: string): Promise<Response> {
  let res: Response;
  try {
    res = await timedFetch(deps, url, { headers: { Accept: "application/vnd.github+json" } });
  } catch (err) {
    if (err instanceof LoaderError) throw err;
    throw new LoaderError("network", err instanceof Error ? err.message : "network failure");
  }
  if (res.status === 404) {
    throw new LoaderError("missing", "repository is private or missing");
  }
  if (res.status === 409) {
    throw new LoaderError("empty", "repository is empty");
  }
  if (res.status === 403 || res.status === 429) {
    const reset = res.headers.get("x-ratelimit-reset");
    const resetAt = reset ? Number(reset) : undefined;
    throw new LoaderError(
      "rateLimited",
      resetAt ? `GitHub rate limit exceeded, resets at ${resetAt}` : "GitHub rate limit exceeded",
      Number.isFinite(resetAt) ? resetAt : undefined,
    );
  }
  if (!res.ok) {
    throw new LoaderError("network", `GitHub request failed with ${res.status}`);
  }
  return res;
}

function selectFiles(tree: TreeEntry[]): {
  kept: { path: string; size: number }[];
  trimmed: TrimmedFile[];
  bytes: number;
} {
  const kept: { path: string; size: number }[] = [];
  const trimmed: TrimmedFile[] = [];
  let bytes = 0;
  for (const entry of tree) {
    if (entry.type && entry.type !== "blob") continue;
    const size = entry.size ?? 0;
    if (pathHasSkippedDir(entry.path)) continue;
    if (size > MAX_FILE_BYTES && looksLikeSource(entry.path)) {
      trimmed.push({ path: entry.path, reason: "file-size" });
      continue;
    }
    if (!keepCollectedFile(entry.path, size)) {
      if (looksLikeSource(entry.path) || entry.path.endsWith("package.json") || entry.path.endsWith("tsconfig.json")) {
        trimmed.push({ path: entry.path, reason: size > MAX_FILE_BYTES ? "file-size" : "filtered" });
      }
      continue;
    }
    kept.push({ path: entry.path, size });
    bytes += size;
  }
  kept.sort((a, b) => cmp(a.path, b.path));
  return { kept, trimmed, bytes };
}

function looksLikeSource(path: string): boolean {
  return keepCollectedFile(path, 0) || path.endsWith(".ts") || path.endsWith(".js") || path.endsWith(".py");
}

async function fetchFile(
  deps: LoaderDeps,
  owner: string,
  repo: string,
  sha: string,
  path: string,
): Promise<string> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const cdn = `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${sha}/${encoded}`;
  try {
    const res = await timedFetch(deps, cdn);
    if (res.ok) return res.text();
  } catch (err) {
    if (err instanceof LoaderError && err.kind === "aborted") throw err;
  }
  const raw = `https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${encoded}`;
  try {
    const res = await timedFetch(deps, raw);
    if (res.ok) return res.text();
    throw new LoaderError("network", `failed to fetch ${path}`);
  } catch (err) {
    if (err instanceof LoaderError) throw err;
    throw new LoaderError("network", err instanceof Error ? err.message : "network failure");
  }
}

async function timedFetch(deps: LoaderDeps, url: string, init?: RequestInit): Promise<Response> {
  if (deps.signal?.aborted) throw new LoaderError("aborted", "load aborted");
  const timeoutMs = deps.timeoutMs ?? FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  deps.signal?.addEventListener("abort", onAbort);
  try {
    return await Promise.race([
      deps.fetch(url, { ...init, signal: controller.signal }),
      new Promise<Response>((_, reject) => {
        controller.signal.addEventListener("abort", () => {
          if (deps.signal?.aborted) reject(new LoaderError("aborted", "load aborted"));
          else reject(new LoaderError("timeout", `request timed out after ${timeoutMs} ms`));
        });
      }),
    ]);
  } catch (err) {
    if (err instanceof LoaderError) throw err;
    if (controller.signal.aborted) {
      if (deps.signal?.aborted) throw new LoaderError("aborted", "load aborted");
      throw new LoaderError("timeout", `request timed out after ${timeoutMs} ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener("abort", onAbort);
  }
}

async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      await fn(items[index] as T);
    }
  }
  const n = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: n }, () => worker()));
}

function encodeRef(ref: string): string {
  return ref
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function isSha(value: string): boolean {
  return /^[0-9a-fA-F]{40}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function utf8Bytes(source: string): number {
  return new TextEncoder().encode(source).length;
}
