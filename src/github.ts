import type { Evidence, GraphMeta } from "./types.ts";

export function githubBlobUrl(meta: GraphMeta, evidence: Evidence): string {
  const path = evidence.path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  return `https://github.com/${meta.owner}/${meta.repo}/blob/${meta.sha}/${path}#L${evidence.startLine}-L${evidence.endLine}`;
}
