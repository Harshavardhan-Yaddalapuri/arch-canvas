import { describe, expect, it } from "vitest";
import { scoreTrace } from "../../src/scoreTrace.ts";

describe("scoreTrace", () => {
  it("accepts an exact path", () => {
    expect(scoreTrace(["a", "b"], ["a", "b"]).ok).toBe(true);
  });

  it("accepts a path within one hop", () => {
    expect(scoreTrace(["a", "b", "c"], ["a", "b"]).ok).toBe(true);
    expect(scoreTrace(["a", "c"], ["a", "b"]).ok).toBe(true);
  });

  it("rejects a path more than one hop away", () => {
    expect(scoreTrace(["x", "y", "z"], ["a", "b"]).ok).toBe(false);
  });
});
