import { Excalidraw, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { useEffect, useMemo, useState } from "react";
import { githubBlobUrl } from "./github.ts";
import { layoutGraph } from "./layout.ts";
import { loadBundledGraph, loadManifest } from "./loadBundled.ts";
import { rederiveBundledGraph } from "./rederive.ts";
import { graphToSkeletons } from "./skeletons.ts";
import type { BundledRepoId, Graph, GraphEdge, GraphNode, Manifest, ManifestRepo } from "./types.ts";

type LoadState =
  | { status: "idle" }
  | { status: "loading"; repo: BundledRepoId }
  | { status: "ready"; repo: BundledRepoId; graph: Graph }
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

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [rederive, setRederive] = useState<RederiveState>({ status: "idle" });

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

  async function openRepo(id: BundledRepoId) {
    setSelected(null);
    setSelectedEdge(null);
    setRederive({ status: "idle" });
    setState({ status: "loading", repo: id });
    try {
      const graph = await loadBundledGraph(id);
      setState({ status: "ready", repo: id, graph });
    } catch (err) {
      setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
    }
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
        setState({ status: "ready", repo: repo.id, graph: result.graph });
      }
    } catch (err) {
      setRederive({ status: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  const layout = useMemo(() => {
    if (state.status !== "ready") return { nodes: {} };
    return layoutGraph(state.graph);
  }, [state]);

  const scene = useMemo(() => {
    if (state.status !== "ready") return [];
    return convertToExcalidrawElements(graphToSkeletons(state.graph, layout));
  }, [state, layout]);

  const activeRepo =
    manifest && (state.status === "ready" || state.status === "loading")
      ? manifest.repos.find((repo) => repo.id === state.repo)
      : undefined;

  return (
    <div className="app">
      <div className="toolbar">
        <strong>arch-canvas</strong>
        <label>
          Repo{" "}
          <select
            aria-label="bundled repo"
            value={state.status === "ready" || state.status === "loading" ? state.repo : "fastapi"}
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
          placeholder="public URLs arrive in C2"
          disabled
        />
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
        <span data-testid="node-count">
          {state.status === "ready" ? String(state.graph.nodes.length) : "0"}
        </span>
        <span data-testid="rederive-status">
          {rederive.status === "done"
            ? `${rederive.equal ? "match" : "mismatch"} ${Math.round(rederive.parseMs)}ms`
            : rederive.status === "error"
              ? rederive.message
              : rederive.status}
        </span>
      </div>
      <div className="workspace">
        <div className="canvas" data-testid="canvas">
          {state.status === "ready" ? (
            <Excalidraw
              key={state.repo}
              initialData={{ elements: scene }}
              viewModeEnabled
              zenModeEnabled
              onChange={(elements, appState) => {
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
            <p>{state.status === "error" ? state.message : "Loading map…"}</p>
          )}
          {state.status === "ready"
            ? state.graph.nodes.map((node) => {
                const box = layout.nodes[node.id];
                if (!box) return null;
                return (
                  <button
                    key={node.id}
                    type="button"
                    className="canvas-hit"
                    data-testid={`canvas-hit-${node.id}`}
                    aria-label={`inspect ${node.label}`}
                    style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
                    onClick={() => {
                      setSelected(node);
                      setSelectedEdge(null);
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
  return (
    <div>
      <p>Click a node or edge to inspect evidence.</p>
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
