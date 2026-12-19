import { loadEvalQuestions, mockProviderFor, runEval } from "./traceEvalLib.ts";
import { createProvider } from "../src/provider.ts";
import type { ProviderKind } from "../src/traceTypes.ts";

const mock = process.argv.includes("--mock") || process.env.ARCH_CANVAS_EVAL_MOCK === "1";
const questions = loadEvalQuestions();

if (questions.length !== 20) {
  console.error(`expected 20 questions, got ${questions.length}`);
  process.exit(1);
}

if (mock) {
  const report = await runEval({ questions, providerFor: mockProviderFor });
  console.log(JSON.stringify(report, null, 2));
  if (report.passed !== report.total) process.exit(1);
} else {
  const kind = (process.env.ARCH_CANVAS_PROVIDER ?? "") as ProviderKind;
  const model = process.env.ARCH_CANVAS_MODEL ?? "";
  const apiKey = process.env.ARCH_CANVAS_API_KEY ?? "";
  const baseUrl = process.env.ARCH_CANVAS_BASE_URL;
  if (kind !== "openrouter" && kind !== "openai" && kind !== "anthropic" && kind !== "ollama") {
    console.error("set ARCH_CANVAS_PROVIDER to openrouter, openai, anthropic, or ollama");
    process.exit(1);
  }
  if (model === "") {
    console.error("set ARCH_CANVAS_MODEL");
    process.exit(1);
  }
  if (kind !== "ollama" && apiKey === "") {
    console.error("set ARCH_CANVAS_API_KEY");
    process.exit(1);
  }
  const provider = createProvider(kind, {
    fetch: globalThis.fetch.bind(globalThis),
    baseUrl,
    apiKey,
    model,
  });
  const report = await runEval({
    questions,
    providerFor: () => provider,
  });
  console.log(JSON.stringify(report, null, 2));
}
