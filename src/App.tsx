import { Excalidraw, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { useEffect, useMemo, useState } from "react";
import { githubBlobUrl } from "./github.ts";
import { layoutGraph } from "./layout.ts";
import { loadBundledGraph, loadManifest } from "./loadBundled.ts";
import { graphToSkeletons } from "./skeletons.ts";
import type { BundledRepoId, Graph, GraphNode, Manifest } from "./types.ts";

type LoadState =
  | { status: "idle" }
  | { status: "loading"; repo: BundledRepoId }
  | { status: "ready"; repo: BundledRepoId; graph: Graph }
  | { status: "error"; message: string };

const REPOS: BundledRepoId[] = ["fastapi", "hono", "fastify", "flask"];

function isRepoId(value: string): value is BundledRepoId {
  return value === "fastapi" || value === "hono" || value === "fastify" || value === "flask";
}

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const [selected, setSelected] = useState<GraphNode | null>(null);

  useEffect(() => {
    void loadManifest()
      .then(setManifest)
      .catch((err: unknown) => {
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
      });
  }, []);

  useEffect(() => {
    void openRepo("fastapi");
  }, []);

  async function openRepo(id: BundledRepoId) {
    setSelected(null);
    setState({ status: "loading", repo: id });
    try {
      const graph = await loadBundledGraph(id);
      setState({ status: "ready", repo: id, graph });
    } catch (err) {
      setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  const scene = useMemo(() => {
    if (state.status !== "ready") return [];
    return convertToExcalidrawElements(graphToSkeletons(state.graph, layoutGraph(state.graph)));
  }, [state]);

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
        <span data-testid="load-status">{state.status}</span>
        <span data-testid="node-count">
          {state.status === "ready" ? String(state.graph.nodes.length) : "0"}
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
                if (node) setSelected(node);
              }}
            />
          ) : (
            <p>{state.status === "error" ? state.message : "Loading map…"}</p>
          )}
        </div>
        <aside className="inspector" data-testid="inspector">
          <h2>Inspector</h2>
          {state.status === "ready" ? (
            <NodeList
              graph={state.graph}
              selected={selected}
              onSelect={setSelected}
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
  onSelect: (node: GraphNode) => void;
}) {
  const stores = props.graph.nodes.filter((n) => n.kind === "store" || n.kind === "module");
  return (
    <div>
      <p>Click a node id to inspect evidence.</p>
      <ul>
        {stores.slice(0, 40).map((node) => (
          <li key={node.id}>
            <button type="button" data-testid={`node-${node.id}`} onClick={() => props.onSelect(node)}>
              {node.label}
            </button>
          </li>
        ))}
      </ul>
      {props.selected ? (
        <div data-testid="evidence-list">
          <h3>
            {props.selected.kind}: {props.selected.label}
          </h3>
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
    </div>
  );
}
