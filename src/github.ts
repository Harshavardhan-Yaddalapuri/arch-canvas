import type { Evidence, GraphMeta } from "./types.ts";

export function githubBlobUrl(meta: GraphMeta, evidence: Evidence): string {
  return `https://github.com/${meta.owner}/${meta.repo}/blob/${meta.sha}/${evidence.path}#L${evidence.startLine}-L${evidence.endLine}`;
}
