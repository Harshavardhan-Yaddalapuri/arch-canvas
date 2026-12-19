import type { Evidence } from "./types.ts";

export const CITATION_MAX_SPAN_LINES = 30;

const IDENT_CONT = /[A-Za-z0-9_$]/;
const PATH_CONT = /[A-Za-z0-9_$./-]/;

export function citationSpanValid(
  span: Evidence,
  lines: string[],
  factKind: string,
): boolean {
  if (span.startLine < 1 || span.endLine > lines.length || span.startLine > span.endLine) {
    return false;
  }
  const lineCount = span.endLine - span.startLine + 1;
  if (lineCount > CITATION_MAX_SPAN_LINES) {
    return false;
  }
  if (factKind.length === 0) {
    return false;
  }
  const startText = lines[span.startLine - 1] ?? "";
  if (span.token === "") {
    return startText.trim() === "";
  }
  return tokenOnLine(startText, span.token);
}

function continuesToken(ch: string, token: string): boolean {
  if (!ch) return false;
  if (token.startsWith("/") || token.startsWith(".")) return PATH_CONT.test(ch);
  if (token.includes(".") && !token.includes("/")) return IDENT_CONT.test(ch) || ch === ".";
  return IDENT_CONT.test(ch);
}

function tokenOnLine(line: string, token: string): boolean {
  let from = 0;
  while (from <= line.length) {
    const idx = line.indexOf(token, from);
    if (idx < 0) return false;
    const before = idx === 0 ? "" : (line[idx - 1] ?? "");
    const after = line[idx + token.length] ?? "";
    if (!continuesToken(before, token) && !continuesToken(after, token)) return true;
    from = idx + 1;
  }
  return false;
}
