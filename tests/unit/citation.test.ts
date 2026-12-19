import { describe, expect, it } from "vitest";
import { citationSpanValid } from "../../src/citation.ts";

describe("citationSpanValid", () => {
  it("rejects a whole-file span whose token sits on one line", () => {
    const lines = Array.from({ length: 40 }, (_, i) => (i === 10 ? 'path = "/{id}"' : "x"));
    expect(
      citationSpanValid(
        { path: "items.py", startLine: 1, endLine: 40, token: "/{id}" },
        lines,
        "handles",
      ),
    ).toBe(false);
  });

  it("accepts a token on the start line", () => {
    expect(
      citationSpanValid(
        { path: "a.ts", startLine: 2, endLine: 2, token: "health" },
        ["import x", "app.get('/health')"],
        "handles",
      ),
    ).toBe(true);
  });
});
