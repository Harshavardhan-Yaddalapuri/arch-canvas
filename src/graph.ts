import {
  edgeId,
  externalId,
  moduleDir,
  moduleId,
  packageId,
  queueId,
  routeId,
  storeId,
} from "./ids.ts";
import { cmp, sortById } from "./stable.ts";
import type {
  EdgeKind,
  Evidence,
  FileFacts,
  Graph,
  GraphEdge,
  GraphMeta,
  GraphNode,
  NodeKind,
} from "./types.ts";

export type TsConfig = {
  compilerOptions?: {
    baseUrl?: string;
    paths?: Record<string, string[]>;
  };
};

const EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"];

export function buildGraph(files: FileFacts[], meta: GraphMeta, tsconfig?: TsConfig): Graph {
  const ordered = [...files].sort((a, b) => cmp(a.path, b.path));
  const paths = new Set(ordered.map((f) => f.path));
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const errors: { path: string; message: string }[] = [];
  const skipped: string[] = [];

  for (const file of ordered) {
    if (file.error) {
      errors.push({ path: file.path, message: file.error });
      skipped.push(file.path);
      continue;
    }
    const dir = moduleDir(file.path);
    const mid = moduleId(dir);
    const lead = file.definitions.find((d) => d.kind === "lead");
    addNode(nodes, {
      id: mid,
      kind: "module",
      label: dir,
      files: [file.path],
      evidence: [
        lead
          ? ev(lead.span, lead.token)
          : {
              path: file.path,
              startLine: 1,
              endLine: 1,
              token: file.path.split("/").pop() ?? file.path,
            },
      ],
    });

    for (const route of file.routes) {
      const id = routeId(route.method, route.path);
      addNode(nodes, {
        id,
        kind: "route",
        label: `${route.method} ${route.path}`,
        files: [file.path],
        evidence: [ev(route.span, route.token)],
        ...(route.prefixUnresolved
          ? {
              prefixUnresolved: true,
              prefixEvidence: route.prefixEvidence?.map((span) => ev(span, route.token)),
            }
          : {}),
      });
      addEdge(edges, "handles", mid, id, ev(route.span, route.token));
    }

    for (const store of file.stores) {
      const id = storeId(store.name);
      addNode(nodes, {
        id,
        kind: "store",
        label: store.name,
        files: [file.path],
        evidence: [ev(store.span, store.token)],
      });
      if (store.access === "define") continue;
      const kind: EdgeKind = store.access === "read" ? "reads" : "writes";
      addEdge(edges, kind, mid, id, ev(store.span, store.token));
    }

    for (const ext of file.externals) {
      const id = externalId(ext.host);
      addNode(nodes, {
        id,
        kind: "external",
        label: ext.host,
        files: [file.path],
        evidence: [ev(ext.span, ext.token)],
      });
      addEdge(edges, "calls", mid, id, ev(ext.span, ext.token));
    }

    for (const queue of file.queues) {
      const id = queueId(queue.name);
      addNode(nodes, {
        id,
        kind: "queue",
        label: queue.name,
        files: [file.path],
        evidence: [ev(queue.span, queue.token)],
      });
      const kind: EdgeKind = queue.role === "consume" ? "consumes" : "publishes";
      addEdge(edges, kind, mid, id, ev(queue.span, queue.token));
    }

    for (const imp of file.imports) {
      const resolved = resolveImport(file.path, imp.specifier, paths, tsconfig);
      if (resolved) {
        const targetDir = moduleDir(resolved);
        const tid = moduleId(targetDir);
        if (tid !== mid) {
          addEdge(edges, "imports", mid, tid, ev(imp.span, imp.token));
        }
      } else if (isPackageSpecifier(imp.specifier)) {
        const pid = packageId(packageName(imp.specifier));
        addNode(nodes, {
          id: pid,
          kind: "package",
          label: packageName(imp.specifier),
          files: [file.path],
          evidence: [ev(imp.span, imp.token)],
        });
        addEdge(edges, "imports", mid, pid, ev(imp.span, imp.token));
      }
    }
  }

  const graph: Graph = {
    meta: {
      ...meta,
      skipped: [...skipped].sort(cmp),
      nodeCap: 150,
    },
    nodes: sortById([...nodes.values()]).map((n) => ({
      ...n,
      files: [...new Set(n.files)].sort(cmp),
      evidence: sortEvidence(n.evidence),
    })),
    edges: sortById([...edges.values()]).map((e) => ({
      ...e,
      evidence: sortEvidence(e.evidence),
    })),
    errors: [...errors].sort((a, b) => cmp(a.path, b.path)),
  };
  return capNodes(graph, 150);
}

function capNodes(graph: Graph, cap: number): Graph {
  if (graph.nodes.length <= cap) return graph;
  const ranked = [...graph.nodes].sort((a, b) => {
    if (b.evidence.length !== a.evidence.length) return b.evidence.length - a.evidence.length;
    return cmp(a.id, b.id);
  });
  const keep = new Set(ranked.slice(0, cap).map((n) => n.id));
  return {
    ...graph,
    meta: { ...graph.meta, capped: true, nodeCap: cap },
    nodes: sortById(graph.nodes.filter((n) => keep.has(n.id))),
    edges: sortById(graph.edges.filter((e) => keep.has(e.from) && keep.has(e.to))),
  };
}

function addNode(nodes: Map<string, GraphNode>, node: GraphNode): void {
  const existing = nodes.get(node.id);
  if (!existing) {
    nodes.set(node.id, node);
    return;
  }
  existing.files.push(...node.files);
  existing.evidence.push(...node.evidence);
  if (node.prefixUnresolved) existing.prefixUnresolved = true;
  if (node.prefixEvidence) {
    existing.prefixEvidence = [...(existing.prefixEvidence ?? []), ...node.prefixEvidence];
  }
}

function addEdge(
  edges: Map<string, GraphEdge>,
  kind: EdgeKind,
  from: string,
  to: string,
  evidence: Evidence,
): void {
  const id = edgeId(kind, from, to);
  const existing = edges.get(id);
  if (!existing) {
    edges.set(id, { id, from, to, kind, weight: 1, evidence: [evidence] });
    return;
  }
  existing.weight += 1;
  existing.evidence.push(evidence);
}

function ev(span: { path: string; startLine: number; endLine: number }, token: string): Evidence {
  return { ...span, token };
}

function sortEvidence(items: Evidence[]): Evidence[] {
  return [...items].sort((a, b) => {
    const p = cmp(a.path, b.path);
    if (p !== 0) return p;
    if (a.startLine !== b.startLine) return a.startLine - b.startLine;
    if (a.endLine !== b.endLine) return a.endLine - b.endLine;
    return cmp(a.token, b.token);
  });
}

export function resolveImport(
  fromPath: string,
  specifier: string,
  paths: Set<string>,
  tsconfig?: TsConfig,
): string | null {
  if (specifier.startsWith(".")) {
    if (fromPath.endsWith(".py")) {
      return resolvePythonRelative(fromPath, specifier, paths);
    }
    return resolveRelative(fromPath, specifier, paths);
  }
  if (fromPath.endsWith(".py")) {
    return resolvePythonAbsolute(specifier, paths, fromPath);
  }
  const mapped = resolveTsPaths(specifier, tsconfig);
  if (mapped) {
    const hit = resolveRelative(fromPath, mapped.startsWith(".") ? mapped : `./${mapped}`, paths, true);
    if (hit) return hit;
    const asFile = tryFile(mapped, paths);
    if (asFile) return asFile;
  }
  return tryFile(specifier, paths);
}

function resolveRelative(
  fromPath: string,
  specifier: string,
  paths: Set<string>,
  fromRoot = false,
): string | null {
  const base = fromRoot ? specifier.replace(/^\.\//, "") : joinPath(moduleDir(fromPath), specifier);
  return tryFile(base, paths);
}

function resolvePythonRelative(fromPath: string, specifier: string, paths: Set<string>): string | null {
  const dots = specifier.match(/^\.+/)?.[0].length ?? 0;
  const rest = specifier.slice(dots).replace(/^\./, "");
  let dir = moduleDir(fromPath);
  for (let i = 1; i < dots; i += 1) {
    dir = parentDir(dir);
  }
  if (dots === 1 && rest === "") {
    return tryFile(dir === "." ? "__init__" : `${dir}/__init__`, paths) ?? tryFile(dir, paths);
  }
  const target = rest ? (dir === "." ? rest.replaceAll(".", "/") : `${dir}/${rest.replaceAll(".", "/")}`) : dir;
  return tryFile(target, paths);
}

function resolvePythonAbsolute(specifier: string, paths: Set<string>, fromPath: string): string | null {
  const asPath = specifier.replaceAll(".", "/");
  const direct = tryFile(asPath, paths) ?? tryDir(asPath, paths);
  if (direct) return direct;
  const hits: string[] = [];
  for (const path of [...paths].sort(cmp)) {
    if (path.endsWith(`/${asPath}.py`) || path.endsWith(`/${asPath}/__init__.py`)) {
      hits.push(path);
    } else if (specifier.includes(".") && path.includes(`/${asPath}/`) && path.endsWith(".py")) {
      hits.push(path);
    }
  }
  if (!specifier.includes(".") && hits.length > 0) {
    const dirs = new Set(hits.map((path) => path.slice(0, path.lastIndexOf("/"))));
    if (dirs.size !== 1) return null;
  }
  const hit = hits[0] ?? null;
  if (hit && pythonImportVisible(fromPath, hit, specifier)) return hit;
  return findPythonPackageFile(asPath, paths, fromPath, specifier);
}

function findPythonPackageFile(
  asPath: string,
  paths: Set<string>,
  fromPath: string,
  specifier: string,
): string | null {
  const dirs = new Set<string>();
  for (const path of paths) {
    if (path === `${asPath}.py` || path.endsWith(`/${asPath}.py`)) {
      dirs.add(path.slice(0, path.length - asPath.length - 3) || ".");
    }
    const marker = `/${asPath}/`;
    const at = path.startsWith(`${asPath}/`) ? 0 : path.indexOf(marker);
    if (at < 0 && !path.startsWith(`${asPath}/`)) continue;
    const dir = path.startsWith(`${asPath}/`) ? asPath : path.slice(0, at + marker.length - 1);
    dirs.add(dir);
  }
  const ranked = [...dirs].sort(cmp);
  for (const dir of ranked) {
    if (!pythonPackageDir(dir, paths)) continue;
    const child = directPythonChild(dir, paths);
    if (!child) continue;
    if (pythonImportVisible(fromPath, child, specifier) || importerNearPackage(fromPath, dir)) {
      return child;
    }
  }
  return null;
}

function pythonPackageDir(dir: string, paths: Set<string>): boolean {
  if (paths.has(`${dir}/__init__.py`)) return true;
  if (dir.includes("/examples/") || dir.startsWith("examples/")) return false;
  return directPythonChild(dir, paths) !== null;
}

function directPythonChild(dir: string, paths: Set<string>): string | null {
  const prefix = `${dir}/`;
  for (const path of [...paths].sort(cmp)) {
    if (!path.startsWith(prefix) || !path.endsWith(".py")) continue;
    const rest = path.slice(prefix.length);
    if (!rest.includes("/")) return path;
  }
  return null;
}

function importerNearPackage(fromPath: string, dir: string): boolean {
  const fromDir = moduleDir(fromPath);
  return fromDir === dir || fromDir.startsWith(`${dir}/`) || dir.startsWith(`${fromDir}/`);
}

function pythonImportVisible(fromPath: string, resolved: string, specifier: string): boolean {
  const top = specifier.split(".")[0] ?? specifier;
  if (resolved === `${top}.py` || resolved.startsWith(`${top}/`)) return true;
  const dirMarker = `/${top}/`;
  const fileMarker = `/${top}.py`;
  const dirAt = resolved.indexOf(dirMarker);
  let root: string;
  if (dirAt >= 0) root = resolved.slice(0, dirAt);
  else if (resolved.endsWith(fileMarker)) root = resolved.slice(0, resolved.length - fileMarker.length);
  else return false;
  if (root === "") return true;
  return fromPath === root || fromPath.startsWith(`${root}/`);
}

function tryDir(base: string, paths: Set<string>): string | null {
  const prefix = `${base.replace(/\/$/, "")}/`;
  for (const path of [...paths].sort(cmp)) {
    if (path.startsWith(prefix) && path.endsWith(".py")) return path;
  }
  return null;
}

function resolveTsPaths(specifier: string, tsconfig?: TsConfig): string | null {
  const paths = tsconfig?.compilerOptions?.paths;
  if (!paths) return null;
  const baseUrl = tsconfig?.compilerOptions?.baseUrl ?? ".";
  for (const key of Object.keys(paths).sort(cmp)) {
    const targets = paths[key] ?? [];
    if (key.endsWith("/*")) {
      const prefix = key.slice(0, -1);
      if (specifier.startsWith(prefix)) {
        const star = specifier.slice(prefix.length);
        const target = (targets[0] ?? "").replace("/*", `/${star}`).replace(/^\.\//, "");
        return joinPath(baseUrl === "." ? "" : baseUrl, target);
      }
    } else if (key === specifier) {
      return joinPath(baseUrl === "." ? "" : baseUrl, (targets[0] ?? "").replace(/^\.\//, ""));
    }
  }
  return null;
}

function tryFile(base: string, paths: Set<string>): string | null {
  const clean = base.replace(/^\.\//, "").replace(/\/$/, "");
  if (paths.has(clean)) return clean;
  for (const ext of EXTS) {
    if (paths.has(clean + ext)) return clean + ext;
  }
  for (const ext of EXTS) {
    const idx = `${clean}/index${ext}`;
    if (paths.has(idx)) return idx;
  }
  if (paths.has(`${clean}/__init__.py`)) return `${clean}/__init__.py`;
  return null;
}

function parentDir(dir: string): string {
  if (dir === "." || dir === "") return ".";
  const idx = dir.lastIndexOf("/");
  if (idx === -1) return ".";
  return dir.slice(0, idx);
}

function joinPath(dir: string, spec: string): string {
  const parts = [...(dir === "." ? [] : dir.split("/")), ...spec.split("/")];
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/") || ".";
}

function isPackageSpecifier(specifier: string): boolean {
  return !specifier.startsWith(".") && !specifier.startsWith("/");
}

function packageName(specifier: string): string {
  if (specifier.startsWith("@")) {
    const [scope, name] = specifier.split("/");
    return name ? `${scope}/${name}` : specifier;
  }
  const slash = specifier.split("/")[0] ?? specifier;
  if (slash.includes(".") && !slash.startsWith("node:")) {
    return slash.split(".")[0] ?? slash;
  }
  return slash;
}

export type { NodeKind };
