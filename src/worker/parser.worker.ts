import { handleWorkerMessage } from "./handle.ts";
import { isParseRequest } from "./protocol.ts";

const wasmDir = "/wasm";

self.onmessage = async (event: MessageEvent<unknown>) => {
  if (!isParseRequest(event.data)) {
    self.postMessage({ type: "error", message: "expected parse message" });
    return;
  }
  const response = await handleWorkerMessage(event.data, wasmDir);
  self.postMessage(response);
};
