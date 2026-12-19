import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { createRepoCache, type RepoCache } from "./cache.ts";
import { githubBlobUrl } from "./github.ts";
import { groupIds, layoutGraph } from "./layout.ts";
import { loadBundledGraph, loadManifest } from "./loadBundled.ts";
import { graphFromLoaded } from "./loadRemote.ts";
import { createLoader, LoaderError, type LoadProgress } from "./loader.ts";
import { parseRepoUrl } from "./parseRepoUrl.ts";
import { rederiveBundledGraph, loadBundledSources } from "./rederive.ts";
import { graphToScene, rememberPositions, sceneScope, type SceneElement } from "./scene.ts";
import { browserKeyStore } from "./keyStore.ts";
import { createProvider, ProviderError } from "./provider.ts";
import { graphTools } from "./graphTools.ts";
import { runTrace } from "./runTrace.ts";
import { exportScene, importScene, SceneFileError } from "./sceneFile.ts";
import { defaultModel, SettingsPanel, type SettingsValue } from "./SettingsPanel.tsx";
import { TracePanel } from "./TracePanel.tsx";
import type { ProviderKind, SourceCache, UnverifiedHop } from "./traceTypes.ts";
import type { BundledRepoId, Graph, GraphEdge, GraphNode, Layout, Manifest, ManifestRepo } from "./types.ts";
import { sceneEdgeId } from "./scene.ts";

const Excalidraw = lazy(async () => {
  const mod = await import("./canvasApi.ts");
  convertElements = mod.convertToExcalidrawElements;
  return { default: mod.Excalidraw };
});

let convertElements: typeof convertToExcalidrawElements | null = null;

type LoadState =
  | { status: "idle" }
  | { status: "loading"; label: string }
  | {
      status: "ready";
      label: string;
      graph: Graph;
      trimmed: { path: string; reason: string }[];
      files: SourceCache;
      notice?: string;
    }
  | { status: "error"; message: string };

type RederiveState =
  | { status: "idle" }
  | { status: "running"; repo: BundledRepoId }
  | { status: "done"; repo: BundledRepoId; equal: boolean; parseMs: number }
  | { status: "error"; message: string };

const REPOS: BundledRepoId[] = ["fastapi", "hono", "fastify", "flask"];

function isRepoId(value: string): value is BundledRepoId {
  return value === "fastapi" || value === "hono" || value === "fastify" || value === "flask";
}

function bundledIdForState(
  state: Extract<LoadState, { status: "ready" }>,
  manifest: Manifest | null,
): BundledRepoId | undefined {
  if (isRepoId(state.label)) return state.label;
  if (!manifest) return undefined;
  return manifest.repos.find(
    (repo) =>
      repo.owner === state.graph.meta.owner &&
      repo.repo === state.graph.meta.repo &&
      repo.sha === state.graph.meta.sha,
  )?.id;
}

function browserCache(): RepoCache {
  return createRepoCache(indexedDB);
}

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [rederive, setRederive] = useState<RederiveState>({ status: "idle" });
  const [urlValue, setUrlValue] = useState("");
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sceneEls, setSceneEls] = useState<SceneElement[]>([]);
  const previousScene = useRef<SceneElement[]>([]);
  const loadGen = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const apiRef = useRef<{
    updateScene: (scene: { elements: ReturnType<typeof toExcalidraw> }) => void;
    getSceneElements: () => readonly {
      customData?: Record<string, unknown>;
      x: number;
      y: number;
      width: number;
      height: number;
    }[];
    scrollToContent: () => void;
  } | null>(null);
  const [viewport, setViewport] = useState({ scrollX: 0, scrollY: 0, zoom: 1 });
  const lastReady = useRef<LoadState | null>(null);
  const layoutRef = useRef<Layout | null>(null);
  const importedScene = useRef(false);
  const traceAbort = useRef<AbortController | null>(null);
  const [settings, setSettings] = useState<SettingsValue>({
    kind: "openai",
    model: defaultModel("openai"),
    baseUrl: "http://localhost:11434",
    keyDraft: "",
    remember: false,
    hasKey: false,
  });
  const [question, setQuestion] = useState("");
  const [traceRunning, setTraceRunning] = useState(false);
  const [traceError, setTraceError] = useState("");
  const [verifiedPath, setVerifiedPath] = useState<string[]>([]);
  const [unverified, setUnverified] = useState<UnverifiedHop[]>([]);
  const [animated, setAnimated] = useState<string[]>([]);
  const [canvasReady, setCanvasReady] = useState(false);
  const [importError, setImportError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void loadManifest()
      .then((next) => {
        if (!cancelled) setManifest(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void openRepo("fastapi");
  }, []);

  useEffect(() => {
    void import("./canvasApi.ts").then((mod) => {
      convertElements = mod.convertToExcalidrawElements;
      setCanvasReady(true);
    });
  }, []);

  useEffect(() => {
    const labelMenu = () => {
      const menu = document.querySelector('[data-testid="main-menu-trigger"]');
      if (menu && !menu.getAttribute("aria-label")) menu.setAttribute("aria-label", "canvas menu");
    };
    labelMenu();
    const timer = window.setInterval(labelMenu, 500);
    return () => window.clearInterval(timer);
  }, [sceneEls]);

  useEffect(() => {
    const store = browserKeyStore();
    const savedKind = sessionStorage.getItem("arch-canvas:provider");
    const kind: ProviderKind =
      savedKind === "openrouter" || savedKind === "openai" || savedKind === "anthropic" || savedKind === "ollama"
        ? savedKind
        : "openai";
    setSettings({
      kind,
      model: sessionStorage.getItem("arch-canvas:model") ?? defaultModel(kind),
      baseUrl: sessionStorage.getItem("arch-canvas:ollamaBase") ?? "http://localhost:11434",
      keyDraft: "",
      remember: store.remembered(),
      hasKey: store.get() !== "",
    });
  }, []);

  useEffect(() => {
    if (!apiRef.current || sceneEls.length === 0 || !canvasReady) return;
    apiRef.current.updateScene({
      elements: toExcalidraw(sceneEls),
    });
    apiRef.current.scrollToContent();
  }, [sceneEls, canvasReady]);

  useEffect(() => {
    if (state.status !== "ready") {
      setSceneEls([]);
      return;
    }
    if (importedScene.current) {
      importedScene.current = false;
      return;
    }
    let cancelled = false;
    const graph = state.graph;
    void layoutGraph(graph, collapsed)
      .then((next) => {
        if (cancelled) return;
        const live = apiRef.current?.getSceneElements() ?? [];
        if (live.length > 0) {
          rememberPositions(
            live.map((el) => ({
              customData: { archId: typeof el.customData?.archId === "string" ? el.customData.archId : undefined },
              x: el.x,
              y: el.y,
              width: el.width,
              height: el.height,
            })),
            sceneScope(graph),
          );
        }
        layoutRef.current = next;
        const scene = graphToScene(graph, next, previousScene.current);
        previousScene.current = scene;
        setSceneEls(scene);
        if (next.fallback) {
          setState((prev) => (prev.status === "ready" ? { ...prev, notice: "layout fallback" } : prev));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [state, collapsed]);

  async function openRepo(id: BundledRepoId) {
    abortRef.current?.abort();
    const gen = ++loadGen.current;
    setSelected(null);
    setSelectedEdge(null);
    setRederive({ status: "idle" });
    setProgress(null);
    previousScene.current = [];
    setState({ status: "loading", label: id });
    try {
      const graph = await loadBundledGraph(id);
      if (gen !== loadGen.current) return;
      setCollapsed(new Set(groupIds(graph)));
      const ready: LoadState = { status: "ready", label: id, graph, trimmed: [], files: {} };
      lastReady.current = ready;
      setState(ready);
    } catch (err) {
      if (gen !== loadGen.current) return;
      setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  async function openUrl(raw: string) {
    const parsed = parseRepoUrl(raw);
    abortRef.current?.abort();
    const gen = ++loadGen.current;
    if ("error" in parsed) {
      setProgress(null);
      setState({ status: "error", message: `invalid repository URL (${parsed.error})` });
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setSelected(null);
    setSelectedEdge(null);
    setRederive({ status: "idle" });
    previousScene.current = [];
    setState({ status: "loading", label: `${parsed.owner}/${parsed.repo}` });
    try {
      const cache = browserCache();
      const loader = createLoader({
        fetch: globalThis.fetch.bind(globalThis),
        cache,
        now: () => Date.now(),
        signal: controller.signal,
      });
      const loaded = await loader.load(parsed.owner, parsed.repo, parsed.ref, (next) => {
        if (gen === loadGen.current) setProgress(next);
      });
      if (gen !== loadGen.current) return;
      let graph: Graph;
      try {
        graph = await graphFromLoaded(loaded, cache, setProgress);
      } catch (err) {
        if (gen !== loadGen.current) return;
        setProgress(null);
        const kept = lastReady.current;
        if (kept && kept.status === "ready") {
          setState({ ...kept, notice: err instanceof Error ? err.message : "parser worker crashed" });
        } else {
          setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
        }
        return;
      }
      if (gen !== loadGen.current) return;
      const notices = [
        loaded.stale ? "may be stale" : "",
        loaded.cacheNotice ?? "",
        loaded.emptySource ? "no supported source files" : "",
      ].filter((item) => item !== "");
      setCollapsed(new Set(groupIds(graph)));
      const files: SourceCache = {};
      for (const file of loaded.files) files[file.path] = file.source;
      const ready: LoadState = {
        status: "ready",
        label: `${loaded.owner}/${loaded.repo}`,
        graph,
        trimmed: loaded.trimmed,
        files,
        notice: notices.join(". ") || undefined,
      };
      lastReady.current = ready;
      setState(ready);
      setProgress(null);
    } catch (err) {
      if (gen !== loadGen.current) return;
      if (err instanceof LoaderError && err.kind === "aborted") return;
      setProgress(null);
      setState({ status: "error", message: formatLoadError(err) });
    }
  }

  async function clearCache() {
    await browserCache().clear();
  }

  async function runRederive(repo: ManifestRepo) {
    setRederive({ status: "running", repo: repo.id });
    try {
      const result = await rederiveBundledGraph(repo);
      setRederive({
        status: "done",
        repo: repo.id,
        equal: result.equal,
        parseMs: result.parseMs,
      });
      if (result.equal) {
        setCollapsed(new Set(groupIds(result.graph)));
        setState({ status: "ready", label: repo.id, graph: result.graph, trimmed: [], files: {} });
      }
    } catch (err) {
      setRederive({ status: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  const painted = useMemo(() => {
    if (animated.length === 0) return sceneEls;
    const hops = new Map<string, number>();
    animated.forEach((id, index) => {
      hops.set(id, index + 1);
      const edge = state.status === "ready" ? state.graph.edges.find((item) => item.id === id) : undefined;
      if (edge && layoutRef.current) hops.set(sceneEdgeId(edge, layoutRef.current), index + 1);
    });
    return sceneEls.map((el) => {
      const hop = hops.get(el.customData.archId);
      if (!hop) return el;
      return {
        ...el,
        strokeColor: "#e03131",
        customData: { ...el.customData, traceHop: hop },
      };
    });
  }, [sceneEls, animated, state]);

  const scene = useMemo(() => toExcalidraw(painted), [painted, canvasReady]);

  useEffect(() => {
    if (!apiRef.current || painted.length === 0 || !canvasReady) return;
    apiRef.current.updateScene({
      elements: toExcalidraw(painted),
    });
  }, [painted, canvasReady]);

  const activeRepo =
    manifest && (state.status === "ready" || state.status === "loading")
      ? manifest.repos.find((repo) => repo.id === state.label)
      : undefined;

  const groups = state.status === "ready" ? groupIds(state.graph) : [];

  function saveSettings() {
    const store = browserKeyStore();
    sessionStorage.setItem("arch-canvas:provider", settings.kind);
    sessionStorage.setItem("arch-canvas:model", settings.model);
    sessionStorage.setItem("arch-canvas:ollamaBase", settings.baseUrl);
    store.remember(settings.remember);
    if (settings.keyDraft !== "") store.set(settings.keyDraft);
    setSettings((prev) => ({ ...prev, keyDraft: "", hasKey: store.get() !== "" || prev.kind === "ollama" }));
  }

  function forgetKey() {
    browserKeyStore().forget();
    setSettings((prev) => ({ ...prev, keyDraft: "", remember: false, hasKey: false }));
  }

  async function ensureSources(): Promise<SourceCache> {
    if (state.status !== "ready") return {};
    if (Object.keys(state.files).length > 0) return state.files;
    const bundledId = bundledIdForState(state, manifest);
    if (!bundledId) return state.files;
    const loaded = await loadBundledSources(bundledId);
    const files: SourceCache = {};
    for (const file of loaded) files[file.path] = file.source;
    setState((prev) => (prev.status === "ready" ? { ...prev, files } : prev));
    return files;
  }

  async function runTraceAsk() {
    if (state.status !== "ready") return;
    const store = browserKeyStore();
    const key = store.get();
    const kind = savedProvider();
    if (kind !== "ollama" && key === "") {
      setTraceError("no key");
      return;
    }
    traceAbort.current?.abort();
    const controller = new AbortController();
    traceAbort.current = controller;
    setTraceRunning(true);
    setTraceError("");
    setVerifiedPath([]);
    setUnverified([]);
    setAnimated([]);
    try {
      const files = await ensureSources();
      const kind = savedProvider();
      const model = sessionStorage.getItem("arch-canvas:model") ?? defaultModel(kind);
      const baseUrl = sessionStorage.getItem("arch-canvas:ollamaBase") ?? "http://localhost:11434";
      const provider = createProvider(kind, {
        fetch: globalThis.fetch.bind(globalThis),
        baseUrl: kind === "ollama" ? baseUrl : undefined,
        apiKey: key,
        model,
        signal: controller.signal,
      });
      const result = await runTrace({
        provider,
        tools: graphTools(state.graph, files),
        graph: state.graph,
        question,
        maxTurns: 8,
        signal: controller.signal,
      });
      if (result.error) {
        setTraceError(formatTraceError(result.error.kind));
        return;
      }
      setVerifiedPath(result.verifiedPath);
      setUnverified(result.unverified);
      for (let i = 0; i < result.verifiedPath.length; i += 1) {
        if (controller.signal.aborted) break;
        setAnimated(result.verifiedPath.slice(0, i + 1));
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    } catch (err) {
      if (err instanceof ProviderError) setTraceError(formatTraceError(err.kind === "unauthorized" ? "unauthorized" : err.kind === "rateLimited" ? "rateLimited" : "network"));
      else setTraceError("network or CORS failure");
    } finally {
      setTraceRunning(false);
    }
  }

  function cancelTrace() {
    traceAbort.current?.abort();
    setTraceRunning(false);
    setTraceError("trace cancelled");
  }

  function downloadScene() {
    if (state.status !== "ready") return;
    const elements = sceneEls.length > 0 ? sceneEls : previousScene.current;
    const json = exportScene({ elements, graph: state.graph });
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "arch-canvas.excalidraw";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function openSceneFile(file: File) {
    try {
      const text = await file.text();
      const restored = importScene(text);
      importedScene.current = true;
      previousScene.current = restored.elements;
      setSceneEls(restored.elements);
      setImportError("");
      if (restored.graph) {
        const ready: LoadState = {
          status: "ready",
          label: `${restored.graph.meta.owner}/${restored.graph.meta.repo}`,
          graph: restored.graph,
          trimmed: [],
          files: {},
        };
        lastReady.current = ready;
        setState(ready);
      }
    } catch (err) {
      setImportError(err instanceof SceneFileError ? err.message : "invalid excalidraw file");
    }
  }

  return (
    <div className="app">
      <div className="toolbar">
        <strong>arch-canvas</strong>
        <label>
          Repo{" "}
          <select
            aria-label="bundled repo"
            value={state.status === "ready" || state.status === "loading" ? (isRepoId(state.label) ? state.label : "fastapi") : "fastapi"}
            onChange={(e) => {
              const value = e.currentTarget.value;
              if (isRepoId(value)) void openRepo(value);
            }}
          >
            {REPOS.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
        <input
          aria-label="repository url"
          placeholder="owner/repo or GitHub URL"
          value={urlValue}
          onChange={(e) => setUrlValue(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void openUrl(urlValue);
          }}
        />
        <button type="button" data-testid="load-url" onClick={() => void openUrl(urlValue)}>
          Load
        </button>
        <button type="button" data-testid="clear-cache" onClick={() => void clearCache()}>
          Clear cache
        </button>
        <button type="button" data-testid="export-scene" onClick={downloadScene}>
          Export
        </button>
        <label>
          Open
          <input
            aria-label="open excalidraw"
            data-testid="import-scene"
            type="file"
            accept=".excalidraw,application/json"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void openSceneFile(file);
            }}
          />
        </label>
        <button
          type="button"
          data-testid="rederive"
          disabled={!activeRepo || rederive.status === "running"}
          onClick={() => {
            if (activeRepo) void runRederive(activeRepo);
          }}
        >
          Re-derive in browser
        </button>
        <span data-testid="load-status">{state.status}</span>
        <span data-testid="import-error">{importError}</span>
        <span data-testid="load-notice">{state.status === "ready" ? (state.notice ?? "") : ""}</span>
        <span data-testid="node-count">
          {state.status === "ready" ? String(state.graph.nodes.length) : "0"}
        </span>
        <span data-testid="progress">
          {progress ? `${progress.phase} ${progress.done}/${progress.total}` : ""}
        </span>
        <span data-testid="rederive-status">
          {rederive.status === "done"
            ? `${rederive.equal ? "match" : "mismatch"} ${Math.round(rederive.parseMs)}ms`
            : rederive.status === "error"
              ? rederive.message
              : rederive.status}
        </span>
      </div>
      <SettingsPanel value={settings} onChange={setSettings} onSave={saveSettings} onForget={forgetKey} />
      <TracePanel
        question={question}
        onQuestion={setQuestion}
        onTrace={() => void runTraceAsk()}
        onCancel={cancelTrace}
        running={traceRunning}
        error={traceError}
        verifiedPath={verifiedPath}
        unverified={unverified}
        animated={animated}
      />
      {groups.length > 0 ? (
        <div className="groups" data-testid="group-bar">
          {groups.map((group) => {
            const isCollapsed = collapsed.has(group);
            return (
              <button
                key={group}
                type="button"
                data-testid={`group-${group}`}
                onClick={() => {
                  setCollapsed((prev) => {
                    const next = new Set(prev);
                    if (next.has(group)) next.delete(group);
                    else next.add(group);
                    previousScene.current = sceneEls;
                    return next;
                  });
                }}
              >
                {isCollapsed ? `Expand ${group}` : `Collapse ${group}`}
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="workspace">
        <div className="canvas" data-testid="canvas" data-trace-edges={animated.join(",")}>
          {state.status === "ready" && sceneEls.length > 0 && canvasReady ? (
            <Suspense fallback={<p>Loading canvas…</p>}>
            <Excalidraw
              key={`${state.label}:${state.graph.meta.sha}`}
              initialData={{ elements: scene }}
              excalidrawAPI={(api) => {
                apiRef.current = api as NonNullable<typeof apiRef.current>;
              }}
              zenModeEnabled
              onChange={(elements, appState) => {
                setViewport((prev) =>
                  prev.scrollX === appState.scrollX &&
                  prev.scrollY === appState.scrollY &&
                  prev.zoom === appState.zoom.value
                    ? prev
                    : {
                        scrollX: appState.scrollX,
                        scrollY: appState.scrollY,
                        zoom: appState.zoom.value,
                      },
                );
                previousScene.current = elements.map((el) => ({
                  id: el.id,
                  type: el.type === "arrow" ? "arrow" : "rectangle",
                  x: el.x,
                  y: el.y,
                  width: el.width,
                  height: el.height,
                  roughness: 1,
                  strokeColor: "#1e1e1e",
                  backgroundColor: "#ffffff",
                  fillStyle: "hachure",
                  customData: {
                    archId: String(el.customData?.archId ?? ""),
                    archRole:
                      el.customData?.archRole === "edge"
                        ? "edge"
                        : el.customData?.archRole === "group"
                          ? "group"
                          : "node",
                    traceHop: typeof el.customData?.traceHop === "number" ? el.customData.traceHop : undefined,
                  },
                }));
                if (state.status !== "ready") return;
                const selectedId = Object.keys(appState.selectedElementIds)[0];
                if (!selectedId) return;
                const element = elements.find((el) => el.id === selectedId);
                const archId = element?.customData?.archId;
                if (typeof archId !== "string") return;
                const node = state.graph.nodes.find((n) => n.id === archId);
                if (node) {
                  setSelected(node);
                  setSelectedEdge(null);
                }
              }}
            />
            </Suspense>
          ) : (
            <p data-testid="load-error">{state.status === "error" ? state.message : "Loading map…"}</p>
          )}
          {state.status === "ready"
            ? sceneEls
                .filter((el) => el.type === "rectangle")
                .map((el) => {
                const id = el.customData.archId;
                return (
                <button
                  key={id}
                  type="button"
                  className="canvas-hit"
                  data-testid={`canvas-hit-${id}`}
                  aria-label={`inspect ${id}`}
                  style={{
                    left: (el.x + viewport.scrollX) * viewport.zoom,
                    top: (el.y + viewport.scrollY) * viewport.zoom,
                    width: el.width * viewport.zoom,
                    height: el.height * viewport.zoom,
                  }}
                  onClick={() => {
                    const node =
                      state.graph.nodes.find((n) => n.id === id) ??
                      (id.startsWith("group:")
                        ? state.graph.nodes.find((n) => n.id.startsWith(`module:${id.slice("group:".length)}`))
                        : undefined);
                    if (node) {
                      setSelected(node);
                      setSelectedEdge(null);
                    }
                  }}
                />
                );
              })
            : null}
        </div>
        <aside className="inspector" data-testid="inspector">
          <h2>Inspector</h2>
          {state.status === "ready" ? (
            <NodeList
              graph={state.graph}
              trimmed={state.trimmed}
              selected={selected}
              selectedEdge={selectedEdge}
              onSelect={(node) => {
                setSelected(node);
                setSelectedEdge(null);
              }}
              onSelectEdge={(edge) => {
                setSelectedEdge(edge);
                setSelected(null);
              }}
            />
          ) : null}
        </aside>
      </div>
      {manifest ? <span hidden>{manifest.repos.length}</span> : null}
    </div>
  );
}

function NodeList(props: {
  graph: Graph;
  trimmed: { path: string; reason: string }[];
  selected: GraphNode | null;
  selectedEdge: GraphEdge | null;
  onSelect: (node: GraphNode) => void;
  onSelectEdge: (edge: GraphEdge) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const nodes = props.graph.nodes.filter((node) => {
    const hay = `${node.id} ${node.label} ${node.kind}`.toLowerCase();
    return hay.includes(needle);
  });
  const edges = props.graph.edges.filter((edge) => {
    const hay = `${edge.id} ${edge.from} ${edge.to} ${edge.kind}`.toLowerCase();
    return hay.includes(needle);
  });
  const skipped = props.graph.meta.skipped ?? [];
  return (
    <div>
      <p>Click a node or edge to inspect evidence.</p>
      {props.trimmed.length > 0 ? (
        <p data-testid="trimmed-notice">trimmed {props.trimmed.length} files</p>
      ) : null}
      {skipped.length > 0 ? (
        <p data-testid="skipped-notice">skipped {skipped.join(", ")}</p>
      ) : null}
      <input
        aria-label="filter nodes"
        data-testid="node-filter"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        placeholder="Filter nodes"
      />
      <ul data-testid="node-list">
        {nodes.map((node) => (
          <li key={node.id}>
            <button type="button" data-testid={`node-${node.id}`} onClick={() => props.onSelect(node)}>
              {node.label}
            </button>
          </li>
        ))}
      </ul>
      <ul data-testid="edge-list">
        {edges.map((edge) => (
          <li key={edge.id}>
            <button
              type="button"
              data-testid={`edge-${edge.id}`}
              onClick={() => props.onSelectEdge(edge)}
            >
              {edge.kind}: {edge.from} {"->"} {edge.to}
            </button>
          </li>
        ))}
      </ul>
      {props.selected ? (
        <div data-testid="evidence-list">
          <h3>
            {props.selected.kind}: {props.selected.label}
          </h3>
          {props.selected.prefixUnresolved ? (
            <p data-testid="prefix-unresolved">prefixUnresolved</p>
          ) : null}
          {props.selected.evidence.map((ev) => (
            <a
              key={`${ev.path}:${ev.startLine}:${ev.token}`}
              href={githubBlobUrl(props.graph.meta, ev)}
              target="_blank"
              rel="noreferrer"
            >
              {ev.path}:{ev.startLine}-{ev.endLine}
            </a>
          ))}
        </div>
      ) : null}
      {props.selectedEdge ? (
        <div data-testid="evidence-list">
          <h3>
            {props.selectedEdge.kind}: {props.selectedEdge.from} {"->"} {props.selectedEdge.to}
          </h3>
          {props.selectedEdge.evidence.map((ev) => (
            <a
              key={`${ev.path}:${ev.startLine}:${ev.token}`}
              href={githubBlobUrl(props.graph.meta, ev)}
              target="_blank"
              rel="noreferrer"
            >
              {ev.path}:{ev.startLine}-{ev.endLine}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function toExcalidraw(sceneEls: SceneElement[]) {
  if (!convertElements) return [];
  return convertElements(
    sceneEls.map((el) => ({
      type: el.type,
      id: el.id,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      label: el.label,
      customData: el.customData,
      ...(el.type === "arrow" && el.startId && el.endId
        ? { start: { id: el.startId }, end: { id: el.endId } }
        : {}),
    })),
  );
}

function savedProvider(): ProviderKind {
  const saved = sessionStorage.getItem("arch-canvas:provider");
  if (saved === "openrouter" || saved === "openai" || saved === "anthropic" || saved === "ollama") return saved;
  return "openai";
}

function formatTraceError(kind: string): string {
  if (kind === "noKey") return "no key";
  if (kind === "unauthorized") return "provider rejected the key";
  if (kind === "rateLimited") return "provider rate limit exceeded";
  if (kind === "network") return "network or CORS failure";
  if (kind === "malformedTool") return "malformed tool call";
  if (kind === "turnCap") return "trace hit the turn cap";
  if (kind === "cancelled") return "trace cancelled";
  return kind;
}

function formatLoadError(err: unknown): string {
  if (err instanceof LoaderError) {
    if (err.kind === "missing") return "repository is private or missing";
    if (err.kind === "rateLimited") {
      return err.resetAt
        ? `GitHub rate limit exceeded, resets at ${new Date(err.resetAt * 1000).toISOString()}`
        : "GitHub rate limit exceeded";
    }
    if (err.kind === "truncated") return "GitHub truncated the file tree";
    if (err.kind === "oversized") return "repository exceeds the source size cap";
    if (err.kind === "network") return `network failure: ${err.message}`;
    if (err.kind === "timeout") return "request timed out";
    if (err.kind === "empty") return "repository is empty";
    if (err.kind === "aborted") return "load aborted";
    const _exhaustive: never = err.kind;
    return _exhaustive;
  }
  return err instanceof Error ? err.message : String(err);
}
