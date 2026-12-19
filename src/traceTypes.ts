export type ProviderKind = "openrouter" | "openai" | "anthropic" | "ollama";

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  name?: string;
  toolCalls?: ToolCall[];
};

export type ToolSpec = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ToolCall = {
  id: string;
  name: string;
  arguments: unknown;
};

export type ModelTurn = {
  text?: string;
  toolCalls?: ToolCall[];
};

export type TraceErrorKind =
  | "noKey"
  | "unauthorized"
  | "rateLimited"
  | "network"
  | "malformedTool"
  | "turnCap"
  | "cancelled";

export type TraceError = {
  kind: TraceErrorKind;
  message: string;
};

export type UnverifiedHop = {
  edgeId?: string;
  from?: string;
  to?: string;
  reason: string;
};

export type TraceResult = {
  verifiedPath: string[];
  unverified: UnverifiedHop[];
  turns: number;
  error?: TraceError;
};

export type SourceCache = Record<string, string>;
