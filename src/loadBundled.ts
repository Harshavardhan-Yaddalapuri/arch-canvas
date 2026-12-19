import type { BundledRepoId, Graph, Manifest, ManifestRepo } from "./types.ts";

export async function loadManifest(): Promise<Manifest> {
  const res = await fetch("/bundled/manifest.json");
  if (!res.ok) throw new Error("manifest missing");
  return parseManifest(await res.json());
}

export async function loadBundledGraph(id: BundledRepoId): Promise<Graph> {
  const res = await fetch(`/bundled/${id}/graph.json`);
  if (!res.ok) throw new Error(`bundled graph missing: ${id}`);
  return parseGraph(await res.json());
}

function parseManifest(value: unknown): Manifest {
  if (!isRecord(value) || !Array.isArray(value.repos)) {
    throw new Error("invalid manifest");
  }
  return { repos: value.repos.map(parseManifestRepo) };
}

function parseManifestRepo(value: unknown): ManifestRepo {
  if (!isRecord(value)) throw new Error("invalid manifest repo");
  const id = value.id;
  if (id !== "fastapi" && id !== "hono" && id !== "fastify" && id !== "flask") {
    throw new Error("invalid repo id");
  }
  if (typeof value.owner !== "string" || typeof value.repo !== "string" || typeof value.sha !== "string") {
    throw new Error("invalid manifest repo fields");
  }
  if (typeof value.license !== "string" || typeof value.licenseNotice !== "string") {
    throw new Error("invalid manifest license");
  }
  return {
    id,
    owner: value.owner,
    repo: value.repo,
    sha: value.sha,
    license: value.license,
    licenseNotice: value.licenseNotice,
  };
}

function parseGraph(value: unknown): Graph {
  if (!isGraph(value)) throw new Error("invalid graph");
  return value;
}

function isGraph(value: unknown): value is Graph {
  if (!isRecord(value) || !isRecord(value.meta)) return false;
  if (typeof value.meta.owner !== "string" || typeof value.meta.repo !== "string" || typeof value.meta.sha !== "string") {
    return false;
  }
  if (!Array.isArray(value.nodes) || !Array.isArray(value.edges) || !Array.isArray(value.errors)) {
    return false;
  }
  return value.nodes.every(isNode) && value.edges.every(isEdge);
}

function isNode(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.kind === "string" &&
    typeof value.label === "string" &&
    Array.isArray(value.files) &&
    Array.isArray(value.evidence)
  );
}

function isEdge(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.from === "string" &&
    typeof value.to === "string" &&
    typeof value.kind === "string" &&
    typeof value.weight === "number" &&
    Array.isArray(value.evidence)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
