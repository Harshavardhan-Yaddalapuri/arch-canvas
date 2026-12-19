import type { UnverifiedHop } from "./traceTypes.ts";

export function TracePanel(props: {
  question: string;
  onQuestion: (value: string) => void;
  onTrace: () => void;
  onCancel: () => void;
  running: boolean;
  error: string;
  verifiedPath: string[];
  unverified: UnverifiedHop[];
  animated: string[];
}) {
  return (
    <div className="trace" data-testid="trace-panel">
      <input
        aria-label="trace question"
        data-testid="trace-question"
        placeholder="How does a request reach the store?"
        value={props.question}
        onChange={(e) => props.onQuestion(e.currentTarget.value)}
      />
      <button type="button" data-testid="trace-run" disabled={props.running} onClick={props.onTrace}>
        Trace
      </button>
      <button type="button" data-testid="trace-cancel" disabled={!props.running} onClick={props.onCancel}>
        Cancel
      </button>
      <span data-testid="trace-error">{props.error}</span>
      <ol data-testid="trace-path">
        {props.verifiedPath.map((id) => (
          <li key={id}>{id}</li>
        ))}
      </ol>
      <ol data-testid="trace-animated">
        {props.animated.map((id) => (
          <li key={id} data-testid={`trace-hop-${id}`}>
            {id}
          </li>
        ))}
      </ol>
      <ul data-testid="trace-unverified">
        {props.unverified.map((hop, index) => (
          <li key={`${hop.edgeId ?? hop.from ?? "hop"}-${index}`}>
            unverified {hop.edgeId ?? `${hop.from ?? "?"} -> ${hop.to ?? "?"}`}
          </li>
        ))}
      </ul>
    </div>
  );
}
