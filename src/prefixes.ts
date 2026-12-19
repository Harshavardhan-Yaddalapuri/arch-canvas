import type { FileFacts, RouteFact, Span } from "./types.ts";

export function applyMountPrefixes(
  facts: FileFacts[],
  files: { path: string; source: string }[],
): FileFacts[] {
  const sourceByPath = new Map(files.map((f) => [f.path, f.source]));
  const unresolved = collectUnresolvedMounts(files);
  if (unresolved.length === 0) return facts;
  return facts.map((file) => {
    if (file.error || file.routes.length === 0) return file;
    const hit = unresolved.find((item) => item.affects(file.path, sourceByPath.get(file.path) ?? ""));
    if (!hit) return file;
    return {
      ...file,
      routes: file.routes.map((route) => markUnresolved(route, hit.span)),
    };
  });
}

function markUnresolved(route: RouteFact, mountSpan: Span): RouteFact {
  return {
    ...route,
    prefixUnresolved: true,
    prefixEvidence: [...(route.prefixEvidence ?? []), mountSpan, route.span],
  };
}

function collectUnresolvedMounts(
  files: { path: string; source: string }[],
): { span: Span; affects: (path: string, source: string) => boolean }[] {
  const out: { span: Span; affects: (path: string, source: string) => boolean }[] = [];
  for (const file of files) {
    for (const match of file.source.matchAll(/include_router\(([^)]*)\)/g)) {
      const args = match[1] ?? "";
      if (!/\bprefix\s*=/.test(args)) continue;
      if (/prefix\s*=\s*['"]/.test(args)) continue;
      const line = file.source.slice(0, match.index ?? 0).split(/\n/).length;
      out.push({
        span: { path: file.path, startLine: line, endLine: line },
        affects: (path) => path.endsWith(".py"),
      });
    }
    for (const match of file.source.matchAll(/register_blueprint\(([^)]*)\)/g)) {
      const args = match[1] ?? "";
      if (!/\burl_prefix\s*=/.test(args)) continue;
      if (/url_prefix\s*=\s*['"]/.test(args)) continue;
      const line = file.source.slice(0, match.index ?? 0).split(/\n/).length;
      out.push({
        span: { path: file.path, startLine: line, endLine: line },
        affects: (path) => path.endsWith(".py"),
      });
    }
  }
  return out;
}
