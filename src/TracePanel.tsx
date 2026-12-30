import type { ReactNode } from "react";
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
  settings: ReactNode;
}) {
  return (
    <div className="trace" data-testid="trace-panel">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!props.running) props.onTrace();
        }}
      >
        <input
          aria-label="trace question"
          data-testid="trace-question"
          placeholder="Ask about a flow. How does a request reach the store?"
          value={props.question}
          onChange={(e) => props.onQuestion(e.currentTarget.value)}
        />
        <button type="submit" data-testid="trace-run" disabled={props.running}>
          Trace
        </button>
        {props.running ? (
          <button type="button" data-testid="trace-cancel" onClick={props.onCancel}>
            Cancel
          </button>
        ) : null}
      </form>
      {props.settings}
      <p className="trace-error" role="alert" hidden={props.error === ""}>
        <span data-testid="trace-error">{props.error}</span>
        {props.error === "no key" ? ". Add one in Provider settings. It stays in this browser." : null}
      </p>
      {props.animated.length > 0 ? (
        <ol className="steps" aria-hidden="true">
          {props.animated.map((id) => (
            <li key={id}>{readable(id)}</li>
          ))}
        </ol>
      ) : null}
      <ol className="sr" data-testid="trace-path">
        {props.verifiedPath.map((id) => (
          <li key={id}>{id}</li>
        ))}
      </ol>
      <ol className="sr" aria-hidden="true" data-testid="trace-animated">
        {props.animated.map((id) => (
          <li key={id} data-testid={`trace-hop-${id}`}>
            {id}
          </li>
        ))}
      </ol>
      <ul className="unverified" data-testid="trace-unverified">
        {props.unverified.map((hop, index) => (
          <li key={`${hop.edgeId ?? hop.from ?? "hop"}-${index}`}>
            unverified {hop.edgeId ?? `${hop.from ?? "?"} -> ${hop.to ?? "?"}`}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "edge:handles:module:api->route:GET /x" reads as "api handles GET /x". */
function readable(id: string): string {
  const match = /^edge:([a-z]+):[a-z]+:(.*)->[a-z]+:(.*)$/.exec(id);
  return match ? `${match[2]} ${match[1]} ${match[3]}` : id;
}
