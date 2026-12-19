import { describe, expect, it } from "vitest";
import { loadEvalQuestions, mockProviderFor, runEval } from "../../scripts/traceEvalLib.ts";

describe("trace eval harness", () => {
  it("scores 20 labeled questions against a scripted mock model", async () => {
    const questions = loadEvalQuestions();
    expect(questions).toHaveLength(20);
    const report = await runEval({ questions, providerFor: mockProviderFor });
    expect(report.passed).toBe(20);
    expect(report.accuracy).toBe(1);
  });
});
