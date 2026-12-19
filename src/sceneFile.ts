import type { SceneElement } from "./scene.ts";
import type { Graph } from "./types.ts";

export type SceneFile = {
  elements: SceneElement[];
  graph?: Graph;
};

export class SceneFileError extends Error {
  readonly kind = "invalidScene" as const;

  constructor(message = "invalid excalidraw file") {
    super(message);
    this.name = "SceneFileError";
  }
}

export function exportScene(scene: { elements: SceneElement[]; graph: Graph }): string {
  const payload = {
    type: "excalidraw",
    version: 2,
    source: "arch-canvas",
    elements: scene.elements.map((el) => ({
      id: el.id,
      type: el.type,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      angle: 0,
      strokeColor: el.strokeColor,
      backgroundColor: el.backgroundColor,
      fillStyle: el.fillStyle,
      strokeWidth: 1,
      strokeStyle: "solid",
      roughness: el.roughness,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: null,
      seed: 1,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      boundElements: null,
      updated: 1,
      link: null,
      locked: false,
      customData: el.customData,
      ...(el.label ? { label: el.label } : {}),
      ...(el.startId ? { startBinding: { elementId: el.startId, focus: 0, gap: 1 } } : {}),
      ...(el.endId ? { endBinding: { elementId: el.endId, focus: 0, gap: 1 } } : {}),
    })),
    appState: { viewBackgroundColor: "#ffffff" },
    files: {},
    archCanvas: { graph: scene.graph },
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function importScene(json: string): SceneFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    throw new SceneFileError();
  }
  if (!parsed || typeof parsed !== "object") throw new SceneFileError();
  const rec = parsed as { type?: unknown; elements?: unknown; archCanvas?: { graph?: unknown } };
  if (rec.type !== "excalidraw" || !Array.isArray(rec.elements)) {
    throw new SceneFileError();
  }
  const graph = rec.archCanvas?.graph === undefined ? undefined : parseGraph(rec.archCanvas.graph);
  const elements: SceneElement[] = [];
  for (const item of rec.elements) {
    if (!item || typeof item !== "object") continue;
    const el = item as Record<string, unknown>;
    const custom = el.customData && typeof el.customData === "object" ? (el.customData as Record<string, unknown>) : {};
    const archId = typeof custom.archId === "string" ? custom.archId : "";
    const archRole = custom.archRole === "edge" || custom.archRole === "group" ? custom.archRole : "node";
    elements.push({
      id: typeof el.id === "string" ? el.id : `el-${archId}`,
      type: el.type === "arrow" ? "arrow" : "rectangle",
      x: Number(el.x ?? 0),
      y: Number(el.y ?? 0),
      width: Number(el.width ?? 0),
      height: Number(el.height ?? 0),
      roughness: Number(el.roughness ?? 1),
      strokeColor: typeof el.strokeColor === "string" ? el.strokeColor : "#1e1e1e",
      backgroundColor: typeof el.backgroundColor === "string" ? el.backgroundColor : "#ffffff",
      fillStyle: typeof el.fillStyle === "string" ? el.fillStyle : "hachure",
      customData: { archId, archRole },
      ...(el.label && typeof el.label === "object" && typeof (el.label as { text?: unknown }).text === "string"
        ? { label: { text: (el.label as { text: string }).text } }
        : {}),
      ...(bindingId(el.startBinding) ? { startId: bindingId(el.startBinding) } : {}),
      ...(bindingId(el.endBinding) ? { endId: bindingId(el.endBinding) } : {}),
    });
  }
  return { elements, graph };
}

function parseGraph(value: unknown): Graph {
  if (!value || typeof value !== "object") throw new SceneFileError();
  const rec = value as { meta?: unknown; nodes?: unknown; edges?: unknown; errors?: unknown };
  if (!rec.meta || typeof rec.meta !== "object") throw new SceneFileError();
  const meta = rec.meta as { owner?: unknown; repo?: unknown; sha?: unknown };
  if (typeof meta.owner !== "string" || typeof meta.repo !== "string" || typeof meta.sha !== "string") {
    throw new SceneFileError();
  }
  if (!Array.isArray(rec.nodes) || !Array.isArray(rec.edges) || !Array.isArray(rec.errors)) {
    throw new SceneFileError();
  }
  for (const node of rec.nodes) {
    if (!node || typeof node !== "object" || typeof (node as { id?: unknown }).id !== "string") {
      throw new SceneFileError();
    }
  }
  for (const edge of rec.edges) {
    if (!edge || typeof edge !== "object") throw new SceneFileError();
    const item = edge as { id?: unknown; from?: unknown; to?: unknown };
    if (typeof item.id !== "string" || typeof item.from !== "string" || typeof item.to !== "string") {
      throw new SceneFileError();
    }
  }
  return value as Graph;
}

function bindingId(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const id = (value as { elementId?: unknown }).elementId;
  return typeof id === "string" ? id : undefined;
}
