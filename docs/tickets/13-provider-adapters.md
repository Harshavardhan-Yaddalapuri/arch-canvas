# 13: Call OpenRouter, OpenAI, Anthropic, or Ollama with the visitor key

**What to build:** A trace request uses the selected provider. Recorded fixtures prove request shape, headers, tool-call parsing, and 401 or 429 mapping. Anthropic sends the browser-access header.

**Blocked by:** 12

**Status:** ready-for-agent

- [ ] Each provider posts the documented chat body
- [ ] Tool calls parse into one ModelTurn shape
- [ ] 401 and 429 become typed errors
