import { readFileSync } from "node:fs";
import { join } from "node:path";
import { graphTools } from "../src/graphTools.ts";
import { runTrace, type TraceProvider } from "../src/runTrace.ts";
import { scoreTrace } from "../src/scoreTrace.ts";
import type { Graph } from "../src/types.ts";
import type { ModelTurn } from "../src/traceTypes.ts";

export type EvalQuestion = {
  id: string;
  repo: string;
  question: string;
  expectedPath: string[];
};

export type EvalReport = {
  total: number;
  passed: number;
  accuracy: number;
  results: { id: string; ok: boolean; kind: string; predicted: string[] }[];
};

export function loadEvalQuestions(root = process.cwd()): EvalQuestion[] {
  const raw = JSON.parse(readFileSync(join(root, "fixtures/trace-eval.json"), "utf8")) as {
    questions: EvalQuestion[];
  };
  return raw.questions;
}

export function loadBundledGraphSync(repo: string, root = process.cwd()): Graph {
  return JSON.parse(readFileSync(join(root, "bundled", repo, "graph.json"), "utf8")) as Graph;
}

export function mockProviderFor(question: EvalQuestion): TraceProvider {
  return {
    async chat(): Promise<ModelTurn> {
      return { text: JSON.stringify({ path: question.expectedPath }) };
    },
  };
}

export async function runEval(opts: {
  questions: EvalQuestion[];
  providerFor: (question: EvalQuestion) => TraceProvider;
  root?: string;
}): Promise<EvalReport> {
  const results: EvalReport["results"] = [];
  for (const question of opts.questions) {
    const graph = loadBundledGraphSync(question.repo, opts.root);
    const traced = await runTrace({
      provider: opts.providerFor(question),
      tools: graphTools(graph, {}),
      graph,
      question: question.question,
      maxTurns: 8,
    });
    const scored = scoreTrace(traced.verifiedPath, question.expectedPath);
    results.push({
      id: question.id,
      ok: scored.ok && !traced.error,
      kind: traced.error ? traced.error.kind : scored.kind,
      predicted: traced.verifiedPath,
    });
  }
  const passed = results.filter((item) => item.ok).length;
  return {
    total: results.length,
    passed,
    accuracy: results.length === 0 ? 0 : passed / results.length,
    results,
  };
}
