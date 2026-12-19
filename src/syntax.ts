export function rewriteTsForGrammar(source: string): string {
  return source.replace(/export\s+type\s+\*\s+from/g, "export * from");
}

export function delimitersBalanced(source: string): boolean {
  let i = 0;
  const stack: string[] = [];
  const pair: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  while (i < source.length) {
    const ch = source[i] ?? "";
    const next = source[i + 1] ?? "";
    if (ch === "/" && next === "/") {
      const nl = source.indexOf("\n", i);
      i = nl < 0 ? source.length : nl + 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      i = skipQuoted(source, i, ch);
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") stack.push(ch);
    if (ch === ")" || ch === "]" || ch === "}") {
      if (stack.pop() !== pair[ch]) return false;
    }
    i += 1;
  }
  return stack.length === 0;
}

function skipQuoted(source: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < source.length) {
    if (source[i] === "\\") {
      i += 2;
      continue;
    }
    if (source[i] === quote) return i + 1;
    i += 1;
  }
  return source.length;
}
