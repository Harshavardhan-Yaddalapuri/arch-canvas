import type { ProviderKind } from "./traceTypes.ts";

export type SettingsValue = {
  kind: ProviderKind;
  model: string;
  baseUrl: string;
  keyDraft: string;
  remember: boolean;
  hasKey: boolean;
};

const DEFAULT_MODEL: Record<ProviderKind, string> = {
  openrouter: "openai/gpt-4o-mini",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
  ollama: "llama3.2",
};

export function defaultModel(kind: ProviderKind): string {
  return DEFAULT_MODEL[kind];
}

export function SettingsPanel(props: {
  value: SettingsValue;
  onChange: (next: SettingsValue) => void;
  onSave: () => void;
  onForget: () => void;
  onClearCache: () => void;
}) {
  const value = props.value;
  return (
    <details className="settings" data-testid="settings-panel">
      <summary>Provider settings</summary>
      <div className="sheet">
      <label>
        Provider{" "}
        <select
          aria-label="provider"
          data-testid="provider-kind"
          value={value.kind}
          onChange={(e) => {
            const kind = e.currentTarget.value as ProviderKind;
            props.onChange({ ...value, kind, model: defaultModel(kind) });
          }}
        >
          <option value="openrouter">OpenRouter</option>
          <option value="openai">OpenAI</option>
          <option value="anthropic">Anthropic</option>
          <option value="ollama">Ollama</option>
        </select>
      </label>
      <label>
        Model{" "}
        <input
          aria-label="model id"
          data-testid="model-id"
          value={value.model}
          onChange={(e) => props.onChange({ ...value, model: e.currentTarget.value })}
        />
      </label>
      {value.kind === "ollama" ? (
        <label>
          Ollama URL{" "}
          <input
            aria-label="ollama base url"
            data-testid="ollama-base"
            value={value.baseUrl}
            onChange={(e) => props.onChange({ ...value, baseUrl: e.currentTarget.value })}
          />
        </label>
      ) : (
        <label>
          Key{" "}
          <input
            aria-label="provider key"
            data-testid="provider-key"
            type="password"
            autoComplete="off"
            value={value.keyDraft}
            onChange={(e) => props.onChange({ ...value, keyDraft: e.currentTarget.value })}
          />
        </label>
      )}
      <label>
        <input
          type="checkbox"
          data-testid="remember-key"
          checked={value.remember}
          onChange={(e) => props.onChange({ ...value, remember: e.currentTarget.checked })}
        />{" "}
        Remember on this device
      </label>
      <button type="button" data-testid="save-settings" onClick={props.onSave}>
        Save key
      </button>
      <button type="button" data-testid="forget-key" onClick={props.onForget}>
        Forget key
      </button>
      <button type="button" data-testid="clear-cache" onClick={props.onClearCache}>
        Clear saved repos
      </button>
      <span data-testid="key-status">{value.hasKey || value.kind === "ollama" ? "key ready" : "add your key to trace flows"}</span>
      <p data-testid="ollama-origins">
        Local Ollama must allow this page origin. Set OLLAMA_ORIGINS to this site origin, for example
        OLLAMA_ORIGINS=https://your-site.example. Browsers may also block http://localhost from an https page.
      </p>
      </div>
    </details>
  );
}
