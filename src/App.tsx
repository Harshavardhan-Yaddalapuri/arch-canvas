import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { createRepoCache, type RepoCache } from "./cache.ts";
import { groupIds, layoutGraph } from "./layout.ts";
import { loadBundledGraph, loadManifest } from "./loadBundled.ts";
import { graphFromLoaded } from "./loadRemote.ts";
import { createLoader, LoaderError, type LoadProgress } from "./loader.ts";
import { parseRepoUrl } from "./parseRepoUrl.ts";
import { rederiveBundledGraph, loadBundledSources } from "./rederive.ts";
import { graphToScene, KIND_FILL, rememberPositions, sceneScope, type SceneElement } from "./scene.ts";
import { Evidence } from "./Evidence.tsx";
import { loadBundledSource } from "./rederive.ts";
import { browserKeyStore } from "./keyStore.ts";
import { createProvider, ProviderError } from "./provider.ts";
import { graphTools } from "./graphTools.ts";
import { runTrace } from "./runTrace.ts";
import { exportScene, importScene, SceneFileError } from "./sceneFile.ts";
import { defaultModel, SettingsPanel, type SettingsValue } from "./SettingsPanel.tsx";
import { TracePanel } from "./TracePanel.tsx";
import type { ProviderKind, SourceCache, UnverifiedHop } from "./traceTypes.ts";
import type { BundledRepoId, Graph, GraphEdge, GraphNode, Layout, Manifest, ManifestRepo, NodeKind } from "./types.ts";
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
    scrollToContent: (target?: undefined, opts?: { fitToContent: boolean }) => void;
  } | null>(null);
  const [viewport, setViewport] = useState({ scrollX: 0, scrollY: 0, zoom: 1 });
  const lastReady = useRef<LoadState | null>(null);
  /** Set when the next layout should ignore old positions: they'd drop the new boxes on top of others. */
  const relayout = useRef(false);
  const needsFit = useRef(true);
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
  const [hiddenKinds, setHiddenKinds] = useState<Set<NodeKind>>(new Set());
  const [drawing, setDrawing] = useState(false);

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
    apiRef.current.scrollToContent(undefined, { fitToContent: true });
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
    const graph = withoutKinds(state.graph, hiddenKinds);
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
        const scene = graphToScene(graph, next, relayout.current ? undefined : previousScene.current);
        relayout.current = false;
        previousScene.current = scene;
        setSceneEls(scene);
        if (next.fallback) {
          setState((prev) => (prev.status === "ready" ? { ...prev, notice: "layout fallback" } : prev));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [state, collapsed, hiddenKinds]);

  /** Start on the busiest folder with a route or import to show, so the proof panel is never empty. */
  function showMap(graph: Graph) {
    const links = new Map<string, number>();
    for (const edge of graph.edges) {
      links.set(edge.from, (links.get(edge.from) ?? 0) + 1);
      links.set(edge.to, (links.get(edge.to) ?? 0) + 1);
    }
    const first = [...graph.nodes]
      .filter((node) => node.evidence.length > 0)
      .sort((a, b) => Number(b.kind === "route") - Number(a.kind === "route") || (links.get(b.id) ?? 0) - (links.get(a.id) ?? 0))[0];
    setSelected(first ?? null);
    setSelectedEdge(null);
    // Dozens of package boxes drown the map. They stay in the parts list and one tap brings them back.
    const packages = graph.nodes.filter((node) => node.kind === "package").length;
    setHiddenKinds(packages > 12 ? new Set<NodeKind>(["package"]) : new Set());
  }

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
      showMap(graph);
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
      showMap(graph);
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
        strokeColor: "#c2410c",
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
      if (result.verifiedPath.some((id) => id.includes("package:"))) setHiddenKinds(new Set());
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
        showMap(restored.graph);
        setState(ready);
      }
    } catch (err) {
      setImportError(err instanceof SceneFileError ? err.message : "invalid excalidraw file");
    }
  }

  function select(node: GraphNode) {
    setSelected(node);
    setSelectedEdge(null);
  }

  function selectEdge(edge: GraphEdge) {
    setSelectedEdge(edge);
    setSelected(null);
  }

  const readSource = useCallback(
    async (path: string): Promise<string | null> => {
      if (state.status !== "ready") return null;
      const loaded = state.files[path];
      if (loaded !== undefined) return loaded;
      const id = bundledIdForState(state, manifest);
      return id ? loadBundledSource(id, path) : null;
    },
    [state, manifest],
  );

  const graph = state.status === "ready" ? state.graph : null;
  const kinds = graph ? KINDS.filter(([kind]) => graph.nodes.some((node) => node.kind === kind)) : [];
  const picked = selected ? selected.id : null;
  const pickedBox =
    selected && !sceneEls.some((el) => el.customData.archId === selected.id) && selected.id.startsWith("module:")
      ? `group:${selected.id.slice("module:".length).split("/")[0]}`
      : picked;

  return (
    <div className="app">
      <header className="top">
        <h1>arch-canvas</h1>
        <label className="field">
          <span>Example</span>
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
        <form
          className="paste"
          onSubmit={(e) => {
            e.preventDefault();
            void openUrl(urlValue);
          }}
        >
          <input
            aria-label="repository url"
            placeholder="Paste a public GitHub repo, like owner/repo"
            value={urlValue}
            onChange={(e) => setUrlValue(e.currentTarget.value)}
          />
          <button type="submit" data-testid="load-url">
            Map it
          </button>
        </form>
        <div className="files">
          <label className="button">
            Open file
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
          <button type="button" data-testid="export-scene" onClick={downloadScene}>
            Save as Excalidraw
          </button>
        </div>
        <span className="sr" role="status" data-testid="load-status">{state.status}</span>
      </header>

      <aside className="side" aria-label="Parts of the repo">
        {graph ? (
          <>
            <section>
              <h2>Show on the map</h2>
              <div className="kinds">
                {kinds.map(([kind, name]) => (
                  <label key={kind}>
                    <input
                      type="checkbox"
                      checked={!hiddenKinds.has(kind)}
                      onChange={() => {
                        relayout.current = true;
                        setHiddenKinds((prev) => toggled(prev, kind));
                      }}
                    />
                    <i style={{ background: KIND_FILL[kind] }} />
                    {name}
                    <b>{graph.nodes.filter((node) => node.kind === kind).length}</b>
                  </label>
                ))}
              </div>
            </section>
            {groups.length > 0 ? (
              <section>
                <h2>Folders</h2>
                <div className="groups" data-testid="group-bar">
                  {groups.map((group) => (
                    <button
                      key={group}
                      type="button"
                      data-testid={`group-${group}`}
                      aria-expanded={!collapsed.has(group)}
                      onClick={() => {
                        relayout.current = true;
                        setCollapsed((prev) => toggled(prev, group));
                      }}
                    >
                      {collapsed.has(group) ? "Expand" : "Collapse"} <strong>{group}</strong>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            <PartList graph={graph} trimmed={state.status === "ready" ? state.trimmed : []} selected={picked} selectedEdge={selectedEdge?.id ?? null} onSelect={select} onSelectEdge={selectEdge} />
          </>
        ) : null}
      </aside>

      <main className="map">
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
          settings={
            <SettingsPanel value={settings} onChange={setSettings} onSave={saveSettings} onForget={forgetKey} onClearCache={() => void clearCache()} />
          }
        />
        <div className="canvas" data-drawing={drawing} data-testid="canvas" data-trace-edges={animated.join(",")}>
          {state.status === "ready" && sceneEls.length > 0 && canvasReady ? (
            <Suspense fallback={<p className="wait">Drawing the map</p>}>
            <Excalidraw
              key={`${state.label}:${state.graph.meta.sha}`}
              initialData={{ elements: scene }}
              excalidrawAPI={(api) => {
                apiRef.current = api as NonNullable<typeof apiRef.current>;
                needsFit.current = true;
              }}
              zenModeEnabled
              viewModeEnabled={!drawing}
              UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }}
              onChange={(elements, appState) => {
                if (needsFit.current && elements.length > 0 && !appState.isLoading) {
                  needsFit.current = false;
                  requestAnimationFrame(() => apiRef.current?.scrollToContent(undefined, { fitToContent: true }));
                }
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
                  strokeColor: el.strokeColor,
                  backgroundColor: el.backgroundColor,
                  fillStyle: el.fillStyle,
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
            <div className="wait">
              <p data-testid="load-error">{state.status === "error" ? state.message : state.status === "loading" ? `Mapping ${state.label}` : "Drawing the map"}</p>
              {state.status === "error" ? (
                <button type="button" onClick={() => void openRepo("fastapi")}>
                  Open the fastapi example
                </button>
              ) : null}
            </div>
          )}
          {graph && !drawing
            ? sceneEls
                .filter((el) => el.type === "rectangle")
                .map((el) => {
                  const id = el.customData.archId;
                  return (
                    <button
                      key={id}
                      type="button"
                      className="canvas-hit"
                      data-on={id === pickedBox}
                      data-frame={id.startsWith("frame:")}
                      data-testid={`canvas-hit-${id}`}
                      aria-label={`inspect ${id}`}
                      style={{
                        left: (el.x + viewport.scrollX) * viewport.zoom,
                        top: (el.y + viewport.scrollY) * viewport.zoom,
                        width: el.width * viewport.zoom,
                        height: el.height * viewport.zoom,
                      }}
                      onClick={() => {
                        const folder = id.replace(/^(group|frame):/, "");
                        const node =
                          graph.nodes.find((n) => n.id === id) ??
                          graph.nodes.find((n) => n.id === `module:${folder}`) ??
                          graph.nodes.find((n) => n.id.startsWith(`module:${folder}/`));
                        if (node) select(node);
                      }}
                    />
                  );
                })
            : null}
        </div>
        <footer className="status">
          <p>
            <span data-testid="progress">{progress ? `${progress.phase} ${progress.done}/${progress.total}` : ""}</span>
            {graph ? (
              <span>
                <span data-testid="node-count">{graph.nodes.length}</span> parts and {graph.edges.length} links, read from commit{" "}
                <code>{graph.meta.sha.slice(0, 7)}</code>
              </span>
            ) : (
              <span data-testid="node-count" className="sr">0</span>
            )}
            <span data-testid="load-notice" className="notice">{state.status === "ready" ? (state.notice ?? "") : ""}</span>
            <span data-testid="import-error" className="notice">{importError}</span>
          </p>
          <span data-testid="rederive-status" data-state={rederive.status} className={rederive.status === "idle" ? "sr" : "verdict"}>
            {rederive.status === "done"
              ? `${rederive.equal ? "match" : "mismatch"} ${Math.round(rederive.parseMs)}ms`
              : rederive.status === "error"
                ? rederive.message
                : rederive.status}
          </span>
          <button
            type="button"
            data-testid="rederive"
            disabled={!activeRepo || rederive.status === "running"}
            title="Parse the source again in your browser and compare the result with this map"
            onClick={() => {
              if (activeRepo) void runRederive(activeRepo);
            }}
          >
            Check this map
          </button>
          <button type="button" aria-pressed={drawing} onClick={() => setDrawing((on) => !on)}>
            {drawing ? "Stop drawing" : "Draw on it"}
          </button>
        </footer>
      </main>

      <aside className="inspector" data-testid="inspector" aria-label="Proof">
        {graph ? (
          <Evidence graph={graph} node={selected} edge={selectedEdge} readSource={readSource} onSelect={select} />
        ) : null}
      </aside>
      {manifest ? <span hidden>{manifest.repos.length}</span> : null}
    </div>
  );
}

const KINDS: [NodeKind, string][] = [
  ["module", "Folders"],
  ["route", "Routes"],
  ["store", "Data stores"],
  ["external", "Outside services"],
  ["queue", "Queues"],
  ["package", "Packages"],
];

function toggled<T>(prev: Set<T>, item: T): Set<T> {
  const next = new Set(prev);
  if (!next.delete(item)) next.add(item);
  return next;
}

function withoutKinds(graph: Graph, hidden: Set<NodeKind>): Graph {
  if (hidden.size === 0) return graph;
  const nodes = graph.nodes.filter((node) => !hidden.has(node.kind));
  const ids = new Set(nodes.map((node) => node.id));
  return { ...graph, nodes, edges: graph.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)) };
}

function PartList(props: {
  graph: Graph;
  trimmed: { path: string; reason: string }[];
  selected: string | null;
  selectedEdge: string | null;
  onSelect: (node: GraphNode) => void;
  onSelectEdge: (edge: GraphEdge) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const nodes = props.graph.nodes.filter((node) => `${node.id} ${node.label} ${node.kind}`.toLowerCase().includes(needle));
  const edges = props.graph.edges.filter((edge) => `${edge.id} ${edge.kind}`.toLowerCase().includes(needle));
  const names = new Map(props.graph.nodes.map((node) => [node.id, node.label]));
  const skipped = props.graph.meta.skipped ?? [];
  return (
    <section className="parts">
      <input
        type="search"
        aria-label="filter nodes"
        data-testid="node-filter"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        placeholder="Find a part or link"
      />
      {props.trimmed.length > 0 ? <p data-testid="trimmed-notice">trimmed {props.trimmed.length} files</p> : null}
      {skipped.length > 0 ? <p data-testid="skipped-notice">skipped {skipped.join(", ")}</p> : null}
      <h2>Parts</h2>
      <ul data-testid="node-list">
        {nodes.map((node) => (
          <li key={node.id}>
            <button type="button" aria-pressed={props.selected === node.id} data-testid={`node-${node.id}`} onClick={() => props.onSelect(node)}>
              <i style={{ background: KIND_FILL[node.kind] }} />
              {node.label}
            </button>
          </li>
        ))}
      </ul>
      {nodes.length === 0 ? <p>No part matches “{query}”.</p> : null}
      <h2>Links</h2>
      <ul data-testid="edge-list">
        {edges.map((edge) => (
          <li key={edge.id}>
            <button type="button" aria-pressed={props.selectedEdge === edge.id} data-testid={`edge-${edge.id}`} onClick={() => props.onSelectEdge(edge)}>
              <span>
                {names.get(edge.from) ?? edge.from} <em>{edge.kind}</em> {names.get(edge.to) ?? edge.to}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function layer(el: SceneElement): number {
  if (el.customData.archId.startsWith("frame:")) return 0;
  return el.type === "arrow" ? 1 : 2;
}

function toExcalidraw(sceneEls: SceneElement[]) {
  if (!convertElements) return [];
  // Links go first so they sit under the boxes instead of striking through their names.
  const ordered = [...sceneEls].sort((a, b) => layer(a) - layer(b));
  return convertElements(
    ordered.map((el) => ({
      type: el.type,
      id: el.id,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      strokeColor: el.strokeColor,
      backgroundColor: el.backgroundColor,
      fillStyle: "solid" as const,
      strokeWidth: el.customData.traceHop ? 4 : el.type === "arrow" ? 1 : 1.5,
      roughness: 0,
      ...(el.type === "arrow" ? {} : { roundness: { type: 3 as const } }),
      ...(el.label
        ? {
            label: {
              text: el.label.text,
              // Three lines of a long path would outgrow the box.
              fontSize: el.label.text.length > 36 ? 15 : el.label.text.length > 20 ? 17 : 20,
              // Helvetica: the hand-drawn font loads late, so its labels were measured wrong and got cut off.
              fontFamily: 2,
              ...(el.customData.archId.startsWith("frame:") ? { verticalAlign: "top" as const } : {}),
            },
          }
        : {}),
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
