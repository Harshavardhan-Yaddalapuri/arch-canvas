import type { FileFacts, RouteFact, Span } from "./types.ts";

export function applyMountPrefixes(
  facts: FileFacts[],
  files: { path: string; source: string }[],
): FileFacts[] {
  const constants = collectStringConstants(files);
  const mounts = collectMounts(files, constants);
  if (mounts.length === 0) return facts;
  const routeFiles = new Set(
    facts.filter((file) => file.routes.length > 0 && !file.error).map((file) => file.path),
  );
  return facts.map((file) => {
    if (file.error || file.routes.length === 0) return file;
    if (!routeFiles.has(file.path)) return file;
    const mount = mounts.find((item) => item.affects(file.path));
    if (!mount) return file;
    return {
      ...file,
      routes: file.routes.map((route) => applyMount(route, mount)),
    };
  });
}

type Mount = {
  prefix: string | null;
  span: Span;
  affects: (path: string) => boolean;
};

function applyMount(route: RouteFact, mount: Mount): RouteFact {
  if (mount.prefix === null) {
    return {
      ...route,
      prefixUnresolved: true,
      prefixEvidence: [...(route.prefixEvidence ?? []), mount.span, route.span],
    };
  }
  if (!mount.prefix) return route;
  return { ...route, path: joinRoute(mount.prefix, route.path) };
}

function collectMounts(
  files: { path: string; source: string }[],
  constants: Map<string, string>,
): Mount[] {
  const out: Mount[] = [];
  for (const file of files) {
    for (const match of file.source.matchAll(/include_router\(([^)]*)\)/g)) {
      const args = match[1] ?? "";
      if (!/\bprefix\s*=/.test(args)) continue;
      const line = file.source.slice(0, match.index ?? 0).split(/\n/).length;
      out.push({
        prefix: resolvePrefixArg(args, "prefix", constants),
        span: { path: file.path, startLine: line, endLine: line },
        affects: (path) => path.endsWith(".py") && path !== file.path,
      });
    }
    for (const match of file.source.matchAll(/register_blueprint\(([^)]*)\)/g)) {
      const args = match[1] ?? "";
      if (!/\burl_prefix\s*=/.test(args)) continue;
      const line = file.source.slice(0, match.index ?? 0).split(/\n/).length;
      out.push({
        prefix: resolvePrefixArg(args, "url_prefix", constants),
        span: { path: file.path, startLine: line, endLine: line },
        affects: (path) => path.endsWith(".py") && path !== file.path,
      });
    }
  }
  return out;
}

function resolvePrefixArg(
  args: string,
  name: string,
  constants: Map<string, string>,
): string | null {
  const literal = args.match(new RegExp(`${name}\\s*=\\s*['"]([^'"]+)['"]`));
  if (literal?.[1]) return literal[1];
  const ref = args.match(new RegExp(`${name}\\s*=\\s*([\\w.]+)`));
  const key = ref?.[1]?.split(".").pop();
  if (key && constants.has(key)) return constants.get(key) ?? null;
  return null;
}

function collectStringConstants(files: { path: string; source: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of files) {
    for (const match of file.source.matchAll(
      /^\s*([A-Z][A-Z0-9_]*)\s*(?::\s*[\w.[\]]+)?\s*=\s*['"]([^'"]+)['"]/gm,
    )) {
      const name = match[1];
      const value = match[2];
      if (name && value !== undefined && !out.has(name)) out.set(name, value);
    }
  }
  return out;
}

function joinRoute(prefix: string, path: string): string {
  const left = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  const right = path.startsWith("/") ? path : `/${path}`;
  if (right === "/") return left ? `${left}/` : "/";
  return `${left}${right}`;
}
