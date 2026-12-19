import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createProvider, ProviderError } from "../../src/provider.ts";
import type { ChatMessage, ToolSpec } from "../../src/traceTypes.ts";

const fixtures = join(process.cwd(), "fixtures/providers");

function load(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtures, name), "utf8"));
}

const tools: ToolSpec[] = [
  {
    name: "find_nodes",
    description: "Find nodes",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
];

const messages: ChatMessage[] = [{ role: "user", content: "find login" }];

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("createProvider", () => {
  it("posts the OpenAI chat body and parses a tool call", async () => {
    const recorded = load("openai-tool.json") as { request: unknown; response: unknown };
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const provider = createProvider("openai", {
      fetch: async (url, init) => {
        seenUrl = String(url);
        seenInit = init;
        return jsonResponse(200, recorded.response);
      },
      apiKey: "fixture-token",
      model: "gpt-4o-mini",
    });
    const turn = await provider.chat(messages, tools);
    expect(seenUrl).toBe("https://api.openai.com/v1/chat/completions");
    expect(seenInit?.method).toBe("POST");
    const headers = new Headers(seenInit?.headers);
    expect(headers.get("authorization")).toBe("Bearer fixture-token");
    expect(headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(String(seenInit?.body))).toEqual(recorded.request);
    expect(turn.toolCalls).toEqual([
      { id: "call_1", name: "find_nodes", arguments: { query: "login" } },
    ]);
  });

  it("posts the OpenRouter chat body", async () => {
    const recorded = load("openrouter-tool.json") as { request: unknown; response: unknown };
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const provider = createProvider("openrouter", {
      fetch: async (url, init) => {
        seenUrl = String(url);
        seenInit = init;
        return jsonResponse(200, recorded.response);
      },
      apiKey: "fixture-token",
      model: "openai/gpt-4o-mini",
    });
    await provider.chat(messages, tools);
    expect(seenUrl).toBe("https://openrouter.ai/api/v1/chat/completions");
    const headers = new Headers(seenInit?.headers);
    expect(headers.get("authorization")).toBe("Bearer fixture-token");
    expect(JSON.parse(String(seenInit?.body))).toEqual(recorded.request);
  });

  it("posts the Anthropic body with the browser access header", async () => {
    const recorded = load("anthropic-tool.json") as { request: unknown; response: unknown };
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const provider = createProvider("anthropic", {
      fetch: async (url, init) => {
        seenUrl = String(url);
        seenInit = init;
        return jsonResponse(200, recorded.response);
      },
      apiKey: "fixture-token",
      model: "claude-3-5-haiku-latest",
    });
    const turn = await provider.chat(messages, tools);
    expect(seenUrl).toBe("https://api.anthropic.com/v1/messages");
    const headers = new Headers(seenInit?.headers);
    expect(headers.get("x-api-key")).toBe("fixture-token");
    expect(headers.get("anthropic-version")).toBe("2023-06-01");
    expect(headers.get("anthropic-dangerous-direct-browser-access")).toBe("true");
    expect(JSON.parse(String(seenInit?.body))).toEqual(recorded.request);
    expect(turn.toolCalls?.[0]?.name).toBe("find_nodes");
  });

  it("posts the Ollama chat body to the base URL", async () => {
    const recorded = load("ollama-tool.json") as { request: unknown; response: unknown };
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const provider = createProvider("ollama", {
      fetch: async (url, init) => {
        seenUrl = String(url);
        seenInit = init;
        return jsonResponse(200, recorded.response);
      },
      baseUrl: "http://localhost:11434",
      model: "llama3.2",
    });
    const turn = await provider.chat(messages, tools);
    expect(seenUrl).toBe("http://localhost:11434/api/chat");
    expect(JSON.parse(String(seenInit?.body))).toEqual(recorded.request);
    expect(turn.toolCalls?.[0]?.arguments).toEqual({ query: "login" });
  });

  it("sends Ollama tool results with tool_name", async () => {
    const bodies: unknown[] = [];
    const provider = createProvider("ollama", {
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return jsonResponse(200, (load("ollama-tool.json") as { response: unknown }).response);
      },
      baseUrl: "http://localhost:11434",
      model: "llama3.2",
    });
    await provider.chat(
      [
        { role: "user", content: "find login" },
        {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "call_1", name: "find_nodes", arguments: { query: "login" } }],
        },
        { role: "tool", toolCallId: "call_1", name: "find_nodes", content: "[]" },
      ],
      tools,
    );
    const body = bodies[0] as { messages: { role: string; tool_name?: string }[] };
    const tool = body.messages.find((message) => message.role === "tool");
    expect(tool?.tool_name).toBe("find_nodes");
  });

  it("maps 401 and 429", async () => {
    const unauthorized = createProvider("openai", {
      fetch: async () => jsonResponse(401, { error: "no" }),
      apiKey: "bad",
      model: "gpt-4o-mini",
    });
    await expect(unauthorized.chat(messages, tools)).rejects.toMatchObject({ kind: "unauthorized" });
    const limited = createProvider("openai", {
      fetch: async () => jsonResponse(429, { error: "slow" }),
      apiKey: "sk",
      model: "gpt-4o-mini",
    });
    await expect(limited.chat(messages, tools)).rejects.toBeInstanceOf(ProviderError);
    await expect(limited.chat(messages, tools)).rejects.toMatchObject({ kind: "rateLimited" });
  });
});
