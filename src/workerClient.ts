import type { FileFacts, WorkerResponse } from "./types.ts";

export function startParserWorker(): Worker {
  return new Worker(new URL("./worker/parser.worker.ts", import.meta.url), { type: "module" });
}

const PARSE_BATCH = 16;

export async function parseInWorker(
  worker: Worker,
  files: { path: string; source: string }[],
  onBatch?: (done: number, total: number) => void,
): Promise<FileFacts[]> {
  const facts: FileFacts[] = [];
  for (let index = 0; index < files.length; index += PARSE_BATCH) {
    const batch = files.slice(index, index + PARSE_BATCH);
    const parsed = await parseBatch(worker, batch);
    facts.push(...parsed);
    onBatch?.(Math.min(index + batch.length, files.length), files.length);
  }
  if (files.length === 0) onBatch?.(0, 0);
  return facts;
}

function parseBatch(worker: Worker, files: { path: string; source: string }[]): Promise<FileFacts[]> {
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<WorkerResponse>) => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      if (event.data.type === "error") {
        reject(new Error(event.data.message));
        return;
      }
      resolve(event.data.files);
    };
    const onError = (event: ErrorEvent) => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      reject(new Error(event.message || "parser worker crashed"));
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({ type: "parse", files });
  });
}
