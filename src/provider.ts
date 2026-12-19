import type { ChatMessage, ModelTurn, ProviderKind, ToolCall, ToolSpec } from "./traceTypes.ts";

export type ProviderErrorKind = "unauthorized" | "rateLimited" | "network" | "malformed";

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;

  constructor(kind: ProviderErrorKind, message: string) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
  }
}

export type ProviderDeps = {
  fetch: typeof fetch;
  baseUrl?: string;
  apiKey?: string;
  model: string;
  signal?: AbortSignal;
};

export type Provider = {
  chat(messages: ChatMessage[], tools: ToolSpec[]): Promise<ModelTurn>;
};

const DEFAULT_BASE: Record<ProviderKind, string> = {
  openrouter: "https://openrouter.ai/api/v1",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
  ollama: "http://localhost:11434",
};

export function createProvider(kind: ProviderKind, deps: ProviderDeps): Provider {
  return {
    async chat(messages, tools) {
      if (kind === "anthropic") return anthropicChat(deps, messages, tools);
      if (kind === "ollama") return ollamaChat(deps, messages, tools);
      if (kind === "openai" || kind === "openrouter") return openaiChat(kind, deps, messages, tools);
      const _exhaustive: never = kind;
      return _exhaustive;
    },
  };
}

async function openaiChat(
  kind: "openai" | "openrouter",
  deps: ProviderDeps,
  messages: ChatMessage[],
  tools: ToolSpec[],
): Promise<ModelTurn> {
  const base = (deps.baseUrl ?? DEFAULT_BASE[kind]).replace(/\/$/, "");
  const body = {
    model: deps.model,
    messages: messages.map(openaiMessage),
    tools: tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    })),
  };
  const json = await postJson(deps, `${base}/chat/completions`, {
    "content-type": "application/json",
    authorization: `Bearer ${deps.apiKey ?? ""}`,
  }, body);
  return parseOpenAiTurn(json);
}

async function anthropicChat(deps: ProviderDeps, messages: ChatMessage[], tools: ToolSpec[]): Promise<ModelTurn> {
  const base = (deps.baseUrl ?? DEFAULT_BASE.anthropic).replace(/\/$/, "");
  const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
  const body = {
    model: deps.model,
    max_tokens: 1024,
    ...(system ? { system } : {}),
    messages: anthropicMessages(messages.filter((message) => message.role !== "system")),
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    })),
  };
  const json = await postJson(deps, `${base}/v1/messages`, {
    "content-type": "application/json",
    "x-api-key": deps.apiKey ?? "",
    "anthropic-version": "2023-06-01",
    "anthropic-dangerous-direct-browser-access": "true",
  }, body);
  return parseAnthropicTurn(json);
}

async function ollamaChat(deps: ProviderDeps, messages: ChatMessage[], tools: ToolSpec[]): Promise<ModelTurn> {
  const base = (deps.baseUrl ?? DEFAULT_BASE.ollama).replace(/\/$/, "");
  const body = {
    model: deps.model,
    messages: messages.map(ollamaMessage),
    tools: tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    })),
    stream: false,
  };
  const json = await postJson(deps, `${base}/api/chat`, { "content-type": "application/json" }, body);
  return parseOllamaTurn(json);
}

async function postJson(
  deps: ProviderDeps,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<unknown> {
  let res: Response;
  try {
    res = await deps.fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: deps.signal,
    });
  } catch (err) {
    throw new ProviderError("network", err instanceof Error ? err.message : "network failure");
  }
  if (res.status === 401 || res.status === 403) {
    throw new ProviderError("unauthorized", "provider rejected the key");
  }
  if (res.status === 429) {
    throw new ProviderError("rateLimited", "provider rate limit exceeded");
  }
  if (!res.ok) {
    throw new ProviderError("network", `provider request failed with ${res.status}`);
  }
  try {
    return (await res.json()) as unknown;
  } catch {
    throw new ProviderError("malformed", "provider returned invalid JSON");
  }
}

function openaiMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  }
  if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
    return {
      role: "assistant",
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) },
      })),
    };
  }
  return { role: message.role, content: message.content };
}

function ollamaMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "tool",
      tool_name: message.name ?? "",
      content: message.content,
    };
  }
  if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
    return {
      role: "assistant",
      content: message.content || "",
      tool_calls: message.toolCalls.map((call) => ({
        type: "function",
        function: { name: call.name, arguments: call.arguments ?? {} },
      })),
    };
  }
  return { role: message.role, content: message.content };
}

function anthropicMessages(messages: ChatMessage[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let index = 0;
  while (index < messages.length) {
    const message = messages[index];
    if (!message) break;
    if (message.role === "tool") {
      const content: Record<string, unknown>[] = [];
      while (index < messages.length && messages[index]?.role === "tool") {
        const tool = messages[index];
        if (!tool) break;
        content.push({ type: "tool_result", tool_use_id: tool.toolCallId, content: tool.content });
        index += 1;
      }
      out.push({ role: "user", content });
      continue;
    }
    if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
      out.push({
        role: "assistant",
        content: message.toolCalls.map((call) => ({
          type: "tool_use",
          id: call.id,
          name: call.name,
          input: call.arguments ?? {},
        })),
      });
      index += 1;
      continue;
    }
    out.push({ role: message.role === "assistant" ? "assistant" : "user", content: message.content });
    index += 1;
  }
  return out;
}

function parseOpenAiTurn(json: unknown): ModelTurn {
  const root = asRecord(json);
  const choices = Array.isArray(root.choices) ? root.choices : [];
  const first = asRecord(choices[0]);
  const message = asRecord(first.message);
  const toolCalls = parseOpenAiToolCalls(message.tool_calls);
  const text = typeof message.content === "string" ? message.content : undefined;
  return toolCalls.length > 0 ? { text, toolCalls } : { text: text ?? "" };
}

function parseOpenAiToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return [];
  const out: ToolCall[] = [];
  for (const item of value) {
    const rec = asRecord(item);
    const fn = asRecord(rec.function);
    if (typeof fn.name !== "string") continue;
    out.push({
      id: typeof rec.id === "string" ? rec.id : `call_${out.length + 1}`,
      name: fn.name,
      arguments: parseArgs(fn.arguments),
    });
  }
  return out;
}

function parseAnthropicTurn(json: unknown): ModelTurn {
  const root = asRecord(json);
  const content = Array.isArray(root.content) ? root.content : [];
  const toolCalls: ToolCall[] = [];
  const texts: string[] = [];
  for (const item of content) {
    const rec = asRecord(item);
    if (rec.type === "tool_use" && typeof rec.name === "string") {
      toolCalls.push({
        id: typeof rec.id === "string" ? rec.id : `call_${toolCalls.length + 1}`,
        name: rec.name,
        arguments: rec.input ?? {},
      });
    }
    if (rec.type === "text" && typeof rec.text === "string") texts.push(rec.text);
  }
  return toolCalls.length > 0 ? { text: texts.join("\n"), toolCalls } : { text: texts.join("\n") };
}

function parseOllamaTurn(json: unknown): ModelTurn {
  const root = asRecord(json);
  const message = asRecord(root.message);
  const toolCalls = parseOpenAiToolCalls(message.tool_calls);
  const text = typeof message.content === "string" ? message.content : "";
  return toolCalls.length > 0 ? { text, toolCalls } : { text };
}

function parseArgs(value: unknown): unknown {
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }
  return value ?? {};
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}
