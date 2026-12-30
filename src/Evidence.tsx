import { useEffect, useState } from "react";
import { githubBlobUrl } from "./github.ts";
import type { Evidence as Cite, Graph, GraphEdge, GraphNode, NodeKind } from "./types.ts";

const KIND_NAME: Record<NodeKind, string> = {
  module: "Folder",
  route: "Route",
  store: "Data store",
  external: "Outside service",
  queue: "Queue",
  package: "Package",
};
const FIRST = 4;
const BEFORE = 2;
const AFTER = 5;

/** The proof panel: the exact lines a box or link was read from, at the pinned commit. */
export function Evidence(props: {
  graph: Graph;
  node: GraphNode | null;
  edge: GraphEdge | null;
  readSource: (path: string) => Promise<string | null>;
  onSelect: (node: GraphNode) => void;
}) {
  const { graph, node, edge } = props;
  const [all, setAll] = useState(false);
  const id = node?.id ?? edge?.id;
  useEffect(() => setAll(false), [id]);
  if (!node && !edge) return <p className="hint">Pick a box to see the code behind it.</p>;

  const byId = new Map(graph.nodes.map((item) => [item.id, item]));
  const cites = (node ?? edge)?.evidence ?? [];
  const shown = all ? cites : cites.slice(0, FIRST);
  const near = node
    ? graph.edges
        .filter((item) => item.from === node.id || item.to === node.id)
        .map((item) => ({ item, out: item.from === node.id, other: byId.get(item.from === node.id ? item.to : item.from) }))
    : [];

  return (
    <div data-testid="evidence-list">
      <p className="kind">{node ? KIND_NAME[node.kind] : `Link, ${edge?.kind}`}</p>
      <h2>{node ? node.label : `${byId.get(edge?.from ?? "")?.label ?? edge?.from} ${edge?.kind} ${byId.get(edge?.to ?? "")?.label ?? edge?.to}`}</h2>
      {node?.prefixUnresolved ? (
        <p className="notice" data-testid="prefix-unresolved">
          Part of this route’s path is set somewhere the parser couldn’t follow.
        </p>
      ) : null}
      <h3>{cites.length === 1 ? "The line it was read from" : `The ${cites.length} places it was read from`}</h3>
      {shown.map((cite) => (
        <Excerpt key={`${id}:${cite.path}:${cite.startLine}:${cite.token}`} cite={cite} href={githubBlobUrl(graph.meta, cite)} readSource={props.readSource} />
      ))}
      {cites.length > shown.length ? (
        <button type="button" className="more" onClick={() => setAll(true)}>
          Show {cites.length - shown.length} more
        </button>
      ) : null}
      {near.length > 0 ? (
        <>
          <h3>Connected to</h3>
          <ul className="near">
            {near.map(({ item, out, other }) =>
              other ? (
                <li key={item.id}>
                  <button type="button" onClick={() => props.onSelect(other)}>
                    <span>{out ? item.kind : `${item.kind} this`}</span> {other.label}
                  </button>
                </li>
              ) : null,
            )}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function Excerpt(props: { cite: Cite; href: string; readSource: (path: string) => Promise<string | null> }) {
  const { cite, href, readSource } = props;
  const [source, setSource] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    readSource(cite.path).then(
      (text) => live && setSource(text),
      () => live && setSource(null),
    );
    return () => {
      live = false;
    };
  }, [cite.path, readSource]);

  const last = Math.min(cite.endLine, cite.startLine + 11);
  const from = Math.max(1, cite.startLine - BEFORE);
  const lines = source ? source.split("\n").slice(from - 1, last + AFTER) : [];
  return (
    <figure>
      <figcaption>
        <a href={href} target="_blank" rel="noreferrer" title="Open these lines on GitHub">
          {cite.path}:{cite.startLine}
          {cite.endLine === cite.startLine ? "" : `-${cite.endLine}`}
        </a>
      </figcaption>
      {source === null ? (
        <p className="hint">The code isn’t loaded for this map. The link opens it on GitHub.</p>
      ) : (
        <pre tabIndex={0} aria-label={`Code from ${cite.path}`}>
          {source === undefined ? <span className="line"> </span> : null}
          {lines.map((text, index) => {
            const number = from + index;
            const cited = number >= cite.startLine && number <= last;
            return (
              <span key={number} className="line" data-cited={cited}>
                <i>{number}</i>
                {text || " "}
                {"\n"}
              </span>
            );
          })}
        </pre>
      )}
    </figure>
  );
}
