import type { WorkerParseRequest, WorkerResponse } from "../types.ts";

export function isParseRequest(value: unknown): value is WorkerParseRequest {
  if (!value || typeof value !== "object") return false;
  const rec = value as { type?: unknown; files?: unknown };
  return rec.type === "parse" && Array.isArray(rec.files);
}

export type { WorkerParseRequest, WorkerResponse };
