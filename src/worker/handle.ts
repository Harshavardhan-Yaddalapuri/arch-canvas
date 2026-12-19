import { parseFiles } from "../parseFiles.ts";
import type { WorkerParseRequest, WorkerResponse } from "../types.ts";

export async function handleWorkerMessage(
  message: WorkerParseRequest,
  wasmDir: string,
): Promise<WorkerResponse> {
  try {
    const files = await parseFiles(message.files, wasmDir);
    return { type: "facts", files };
  } catch (err) {
    return { type: "error", message: err instanceof Error ? err.message : String(err) };
  }
}
