import { Excalidraw, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRepoCache, type RepoCache } from "./cache.ts";
import { githubBlobUrl } from "./github.ts";
import { groupIds, layoutGraph } from "./layout.ts";
import { loadBundledGraph, loadManifest } from "./loadBundled.ts";
import { graphFromLoaded } from "./loadRemote.ts";
import { createLoader, LoaderError, type LoadProgress } from "./loader.ts";
import { parseRepoUrl } from "./parseRepoUrl.ts";
import { rederiveBundledGraph } from "./rederive.ts";
import { graphToScene, rememberPositions, sceneScope, type SceneElement } from "./scene.ts";
import type { BundledRepoId, Graph, GraphEdge, GraphNode, Manifest, ManifestRepo } from "./types.ts";

type LoadState =
  | { status: "idle" }
  | { status: "loading"; label: string }
  | {
      status: "ready";
      label: string;
      graph: Graph;
      trimmed: { path: string; reason: string }[];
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
    updateScene: (scene: { elements: ReturnType<typeof convertToExcalidrawElements> }) => void;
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
    if (!apiRef.current || sceneEls.length === 0) return;
    apiRef.current.updateScene({
      elements: toExcalidraw(sceneEls),
    });
    apiRef.current.scrollToContent();
  }, [sceneEls]);

  useEffect(() => {
    if (state.status !== "ready") {
      setSceneEls([]);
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
      const ready: LoadState = { status: "ready", label: id, graph, trimmed: [] };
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
      const ready: LoadState = {
        status: "ready",
        label: `${loaded.owner}/${loaded.repo}`,
        graph,
        trimmed: loaded.trimmed,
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
        setState({ status: "ready", label: repo.id, graph: result.graph, trimmed: [] });
      }
    } catch (err) {
      setRederive({ status: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  const scene = useMemo(
    () =>
      toExcalidraw(sceneEls),
    [sceneEls],
  );

  const activeRepo =
    manifest && (state.status === "ready" || state.status === "loading")
      ? manifest.repos.find((repo) => repo.id === state.label)
      : undefined;

  const groups = state.status === "ready" ? groupIds(state.graph) : [];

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
        <div className="canvas" data-testid="canvas">
          {state.status === "ready" && sceneEls.length > 0 ? (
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
  return convertToExcalidrawElements(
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
