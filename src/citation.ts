import type { Evidence } from "./types.ts";

export const CITATION_MAX_SPAN_LINES = 30;

export function citationSpanValid(
  span: Evidence,
  lines: string[],
  factKind: string,
): boolean {
  if (span.startLine < 1 || span.endLine > lines.length || span.startLine > span.endLine) {
    return false;
  }
  const lineCount = span.endLine - span.startLine + 1;
  if (lineCount > CITATION_MAX_SPAN_LINES && factKind !== "definition") {
    return false;
  }
  const startText = lines[span.startLine - 1] ?? "";
  if (span.token === "") {
    return startText.trim() === "";
  }
  if (startText.includes(span.token)) {
    return true;
  }
  if (span.endLine === span.startLine) {
    return false;
  }
  const text = lines.slice(span.startLine - 1, span.endLine).join("\n");
  return text.includes(span.token);
}
