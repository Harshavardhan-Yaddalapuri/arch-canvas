import type { Node } from "web-tree-sitter";
import { langFromPath } from "../lang.ts";
import { lineSpan, walk, type ParseHandle } from "../parser.ts";
import { delimitersBalanced, rewriteTsForGrammar } from "../syntax.ts";
import type { FileFacts, Lang, Span, StoreFact } from "../types.ts";

let handle: ParseHandle | null = null;

export function setParseHandle(next: ParseHandle): void {
  handle = next;
}

export function extractWithParser(lang: Lang, path: string, source: string): FileFacts {
  if (!handle) {
    throw new Error("parser not initialized");
  }
  const empty = emptyFacts(path, lang);
  try {
    const parseSource = lang === "ts" || lang === "tsx" ? rewriteTsForGrammar(source) : source;
    let tree = handle.parse(lang, parseSource);
    if (tree.rootNode.hasError && lang === "ts") {
      tree.delete();
      tree = handle.parse("tsx", parseSource);
    }
    if (tree.rootNode.hasError && !delimitersBalanced(source)) {
      empty.error = "syntax error";
      tree.delete();
      return empty;
    }
    if (lang === "python") {
      fillPython(tree.rootNode, path, source, empty);
    } else {
      fillJs(tree.rootNode, path, source, empty);
    }
    applyLocalPrefixes(lang, source, empty);
    empty.definitions.push(leadDefinition(path, source));
    tree.delete();
    return empty;
  } catch (err) {
    empty.error = err instanceof Error ? err.message : String(err);
    return empty;
  }
}

export function langOrThrow(path: string): Lang {
  const lang = langFromPath(path);
  if (!lang) throw new Error(`unsupported path ${path}`);
  return lang;
}

function leadDefinition(path: string, source: string): FileFacts["definitions"][number] {
  const lines = source.split(/\n/);
  let line = 1;
  let token = " ";
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? "";
    const ident = text.match(/[A-Za-z_$][\w$]*/);
    if (!ident?.[0]) continue;
    line = i + 1;
    token = ident[0];
    break;
  }
  if (token === " ") token = "";
  return {
    name: token,
    kind: "lead",
    token,
    span: { path, startLine: line, endLine: line },
  };
}

function emptyFacts(path: string, lang: Lang): FileFacts {
  return {
    path,
    lang,
    imports: [],
    definitions: [],
    routes: [],
    stores: [],
    externals: [],
    queues: [],
  };
}

function spanOf(path: string, node: Node): Span {
  const lines = lineSpan(node);
  return { path, startLine: lines.startLine, endLine: lines.endLine };
}

function spanContainingToken(path: string, source: string, span: Span, token: string): Span {
  const lines = source.split(/\n/);
  for (let line = span.startLine; line <= span.endLine; line += 1) {
    if ((lines[line - 1] ?? "").includes(token)) {
      return { path, startLine: line, endLine: line };
    }
  }
  return span;
}

function unquote(text: string): string {
  return text.replace(/^['"`]/, "").replace(/['"`]$/, "");
}

function fillJs(root: Node, path: string, source: string, facts: FileFacts): void {
  const framework = detectJsFramework(source, path);
  const receivers = knownRouteReceivers(source);
  walk(root, (node) => {
    if (node.type === "import_statement" || node.type === "export_statement") {
      const src = node.childForFieldName("source");
      if (src) {
        const specifier = unquote(src.text);
        facts.imports.push({ specifier, token: specifier, span: spanOf(path, src) });
        noteJsImport(specifier, path, src, facts);
      }
    }
    if (node.type === "call_expression") {
      const fn = node.childForFieldName("function");
      const args = node.childForFieldName("arguments");
      if (!fn || !args) return;
      if (fn.text === "require") {
        const first = firstString(args);
        if (first) {
          facts.imports.push({
            specifier: first.value,
            token: first.value,
            span: spanOf(path, first.node),
          });
          noteJsImport(first.value, path, first.node, facts);
        }
      }
      if (fn.type === "member_expression") {
        const prop = fn.childForFieldName("property")?.text ?? "";
        const obj = fn.childForFieldName("object")?.text ?? "";
        const method = httpMethod(prop);
        const first = firstString(args);
        if (method && first && first.value.startsWith("/") && receivers.has(obj)) {
          facts.routes.push({
            method,
            path: first.value,
            framework,
            token: first.value,
            span: spanOf(path, first.node),
          });
        }
        if ((obj === "axios" || obj.endsWith(".axios")) && first) {
          pushExternal(facts, first.value, "axios", path, first.node);
        }
      }
      if (fn.text === "fetch") {
        const first = firstString(args);
        if (first) pushExternal(facts, first.value, "fetch", path, first.node);
      }
      if (fn.text === "import") {
        const first = firstString(args);
        if (first) {
          facts.imports.push({
            specifier: first.value,
            token: first.value,
            span: spanOf(path, first.node),
          });
          noteJsImport(first.value, path, first.node, facts);
        }
      }
      if (fn.text === "drizzle") {
        facts.stores.push(store("drizzle", "drizzle", "define", path, node, "drizzle"));
      }
    }
    if (node.type === "new_expression") {
      const ctor = node.childForFieldName("constructor")?.text ?? "";
      if (ctor === "Pool" || ctor === "Client") {
        facts.stores.push(store("pg", "pg", "define", path, node, ctor));
      }
      if (ctor === "PrismaClient") {
        facts.stores.push(store("prisma", "prisma", "define", path, node, ctor));
      }
      if (ctor === "Queue" || ctor === "Worker") {
        const args = node.childForFieldName("arguments");
        const first = args ? firstString(args) : null;
        const name = first?.value ?? "bullmq";
        facts.queues.push({
          name,
          kind: "bullmq",
          role: ctor === "Worker" ? "consume" : "publish",
          token: name,
          span: spanOf(path, node),
        });
      }
      if (ctor === "SQSClient") {
        facts.queues.push({
          name: "sqs",
          kind: "sqs",
          role: "publish",
          token: "SQSClient",
          span: spanOf(path, node),
        });
      }
    }
    if (node.type === "function_declaration" || node.type === "export_statement") {
      noteNextRoute(node, path, facts);
    }
  });
  noteNextPages(path, facts, root);
}

function noteJsImport(specifier: string, path: string, node: Node, facts: FileFacts): void {
  if (specifier === "pg" || specifier.startsWith("pg/")) {
    facts.stores.push(store("pg", "pg", "define", path, node, "pg"));
  }
  if (specifier === "@prisma/client" || specifier === "prisma") {
    facts.stores.push(store("prisma", "prisma", "define", path, node, specifier));
  }
  if (specifier === "drizzle-orm" || specifier.startsWith("drizzle-orm/")) {
    facts.stores.push(store("drizzle", "drizzle", "define", path, node, specifier));
  }
  if (specifier === "mongoose") {
    facts.stores.push(store("mongoose", "mongoose", "define", path, node, specifier));
  }
  if (specifier === "@aws-sdk/client-sqs") {
    facts.queues.push({
      name: "sqs",
      kind: "sqs",
      role: "publish",
      token: specifier,
      span: spanOf(path, node),
    });
  }
}

function knownRouteReceivers(source: string): Set<string> {
  const names = new Set(["app", "router", "fastify", "server", "instance", "bp"]);
  for (const match of source.matchAll(
    /(?:const|let|var)\s+(\w+)\s*=\s*(?:express\s*\(|Fastify\s*\(|fastify\s*\(|Router\s*\(|new\s+Hono\s*\()/g,
  )) {
    if (match[1]) names.add(match[1]);
  }
  return names;
}

function detectJsFramework(source: string, path: string): string {
  if (source.includes("from \"hono\"") || source.includes("from 'hono'") || source.includes("new Hono")) {
    return "hono";
  }
  if (source.includes("fastify") || path.includes("fastify")) return "fastify";
  return "express";
}

function httpMethod(prop: string): string | null {
  const methods = ["get", "post", "put", "patch", "delete", "options", "head", "all"];
  if (methods.includes(prop.toLowerCase())) return prop.toUpperCase();
  return null;
}

function firstString(args: Node): { value: string; node: Node } | null {
  for (const child of args.namedChildren) {
    if (child.type === "string" || child.type === "template_string") {
      return { value: unquote(child.text), node: child };
    }
  }
  return null;
}

function pushExternal(
  facts: FileFacts,
  url: string,
  client: string,
  path: string,
  node: Node,
): void {
  const host = hostOf(url);
  if (!host) return;
  facts.externals.push({
    host,
    client,
    token: host,
    span: spanOf(path, node),
  });
}

function hostOf(url: string): string | null {
  const match = url.match(/^https?:\/\/([^/"'\s]+)/);
  return match?.[1] ?? null;
}

function store(
  name: string,
  kind: string,
  access: StoreFact["access"],
  path: string,
  node: Node,
  token: string,
): StoreFact {
  return { name, kind, access, token, span: spanOf(path, node) };
}

function noteNextRoute(node: Node, path: string, facts: FileFacts): void {
  if (!/\/route\.(t|j)sx?$/.test(path) || !path.includes("/app/") && !path.startsWith("app/")) {
    return;
  }
  const text = node.text;
  const match = text.match(/export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/);
  if (!match) return;
  const method = match[2] ?? "GET";
  facts.routes.push({
    method,
    path: nextAppPath(path),
    framework: "next-app",
    token: method,
    span: spanOf(path, node),
  });
}

function nextAppPath(path: string): string {
  const norm = path.replaceAll("\\", "/");
  const idx = norm.lastIndexOf("/app/");
  const rest = idx >= 0 ? norm.slice(idx + 4) : norm.replace(/^app/, "");
  return rest.replace(/\/route\.(t|j)sx?$/, "") || "/";
}

function noteNextPages(path: string, facts: FileFacts, root: Node): void {
  const norm = path.replaceAll("\\", "/");
  if (!norm.includes("pages/api/")) return;
  if (!/export\s+default/.test(root.text)) return;
  const rel = norm.slice(norm.indexOf("pages/api/") + "pages".length).replace(/\.(t|j)sx?$/, "");
  facts.routes.push({
    method: "ALL",
    path: rel,
    framework: "next-pages",
    token: "export default",
    span: { path, startLine: 1, endLine: 1 },
  });
}

function fillPython(root: Node, path: string, source: string, facts: FileFacts): void {
  walk(root, (node) => {
    if (node.type === "import_statement") {
      for (const child of node.namedChildren) {
        if (child.type === "dotted_name" || child.type === "aliased_import") {
          const name = child.type === "aliased_import" ? child.namedChildren[0]?.text ?? child.text : child.text;
          facts.imports.push({ specifier: name, token: name, span: spanOf(path, child) });
          notePyImport(name, path, child, facts);
        }
      }
    }
    if (node.type === "import_from_statement") {
      const mod = node.childForFieldName("module_name");
      const specifier = mod ? mod.text : relativeModule(node);
      if (specifier) {
        facts.imports.push({ specifier, token: specifier, span: spanOf(path, mod ?? node) });
        notePyImport(specifier, path, mod ?? node, facts);
      }
    }
    if (node.type === "decorator") {
      notePyDecorator(node, path, source, facts);
    }
    if (node.type === "call") {
      const fn = node.childForFieldName("function");
      const args = node.childForFieldName("arguments");
      if (!fn || !args) return;
      if (fn.text === "path" || fn.text.endsWith(".path")) {
        const first = firstString(args);
        if (first) {
          facts.routes.push({
            method: "ALL",
            path: first.value,
            framework: "django",
            token: first.value,
            span: spanOf(path, first.node),
          });
        }
      }
      const client = fn.text;
      if (
        client.startsWith("requests.") ||
        client.startsWith("httpx.") ||
        client === "requests.get" ||
        client === "httpx.get"
      ) {
        const first = firstString(args);
        if (first) pushExternal(facts, first.value, client.split(".")[0] ?? "http", path, first.node);
      }
    }
    if (node.type === "class_definition") {
      notePyClass(node, path, facts);
    }
    if (node.type === "expression_statement" || node.type === "assignment") {
      const text = node.text;
      const table = text.match(/__tablename__\s*=\s*['"]([^'"]+)['"]/);
      if (table?.[1]) {
        const classStore = [...facts.stores].reverse().find((s) => s.kind === "sqlalchemy" && s.span.startLine <= node.startPosition.row + 1);
        if (classStore) {
          classStore.name = table[1];
          classStore.token = table[1];
          classStore.span = spanOf(path, node);
        } else {
          facts.stores.push({
            name: table[1],
            kind: "sqlalchemy",
            access: "define",
            token: table[1],
            span: spanOf(path, node),
          });
        }
      }
    }
  });
}

function relativeModule(node: Node): string | null {
  const text = node.text;
  const match = text.match(/^from\s+(\.+[\w.]*)\s+import/);
  return match?.[1] ?? null;
}

function notePyImport(specifier: string, path: string, node: Node, facts: FileFacts): void {
  if (specifier === "sqlalchemy" || specifier.startsWith("sqlalchemy.") || specifier === "sqlmodel") {
    facts.stores.push(store("sqlalchemy", "sqlalchemy", "define", path, node, specifier));
  }
  if (specifier === "celery" || specifier.startsWith("celery.")) {
    facts.queues.push({
      name: "celery",
      kind: "celery",
      role: "consume",
      token: specifier,
      span: spanOf(path, node),
    });
  }
}

function notePyDecorator(node: Node, path: string, source: string, facts: FileFacts): void {
  const text = node.text;
  const route = text.match(/@[\w.]+\.(get|post|put|patch|delete|route|head|options)\(\s*['"]([^'"]+)['"]/i);
  if (route) {
    const methodRaw = route[1] ?? "get";
    const method = methodRaw.toLowerCase() === "route" ? flaskMethods(text) : methodRaw.toUpperCase();
    const framework = source.includes("FastAPI") || source.includes("APIRouter") || methodRaw.toLowerCase() !== "route"
      ? source.includes("flask") || source.includes("Flask")
        ? "flask"
        : "fastapi"
      : "flask";
    const routePath = route[2] ?? "/";
    const methods = methodRaw.toLowerCase() === "route" ? flaskMethodList(text) : [method];
    for (const verb of methods) {
      const span = spanOf(path, node);
      facts.routes.push({
        method: verb,
        path: routePath,
        framework: methodRaw.toLowerCase() === "route" ? "flask" : framework === "flask" && methodRaw.toLowerCase() !== "route" ? "fastapi" : framework,
        token: routePath,
        span: spanContainingToken(path, source, span, routePath),
      });
    }
  }
  if (/@(?:[\w.]+\.)?(?:task|shared_task)\b/.test(text) || /@job\b/.test(text)) {
    const next = node.nextNamedSibling;
    const name = next?.childForFieldName("name")?.text ?? "task";
    const endNode = next ?? node;
    facts.queues.push({
      name,
      kind: text.includes("job") ? "rq" : "celery",
      role: "consume",
      token: name,
      span: {
        path,
        startLine: endNode.startPosition.row + 1,
        endLine: endNode.endPosition.row + 1,
      },
    });
  }
}

function flaskMethods(text: string): string {
  return flaskMethodList(text)[0] ?? "GET";
}

function flaskMethodList(text: string): string[] {
  const match = text.match(/methods\s*=\s*[[(]([^\])]+)[\])]/);
  if (!match?.[1]) return ["GET"];
  const found = [...match[1].matchAll(/['"]([A-Za-z]+)['"]/g)].map((m) => (m[1] ?? "GET").toUpperCase());
  return found.length > 0 ? found : ["GET"];
}

function applyLocalPrefixes(lang: Lang, source: string, facts: FileFacts): void {
  if (facts.routes.length === 0) return;
  if (lang === "python") {
    const routerPrefixes = new Map<string, { prefix: string; literal: boolean; line: number }>();
    for (const match of source.matchAll(/(\w+)\s*=\s*APIRouter\(([^)]*)\)/g)) {
      const name = match[1] ?? "";
      const prefix = namedStringArg(match[2] ?? "", "prefix");
      routerPrefixes.set(name, {
        prefix: prefix ?? "",
        literal: prefix !== null || !/\bprefix\s*=/.test(match[2] ?? ""),
        line: lineOfIndex(source, match.index ?? 0),
      });
    }
    for (const match of source.matchAll(/(\w+)\s*=\s*Blueprint\(([^)]*)\)/g)) {
      const name = match[1] ?? "";
      const prefix = namedStringArg(match[2] ?? "", "url_prefix");
      routerPrefixes.set(name, {
        prefix: prefix ?? "",
        literal: prefix !== null || !/\burl_prefix\s*=/.test(match[2] ?? ""),
        line: lineOfIndex(source, match.index ?? 0),
      });
    }
    for (const route of facts.routes) {
      const lines = source.split(/\n/);
      let owner: string | undefined;
      for (let lineNo = route.span.startLine; lineNo >= 1; lineNo -= 1) {
        const line = lines[lineNo - 1] ?? "";
        const match = line.match(/@(\w+)\./);
        if (match?.[1]) {
          owner = match[1];
          break;
        }
        if (lineNo < route.span.startLine && line.trim() !== "" && !line.trim().startsWith("@") && !line.trim().startsWith("#")) {
          break;
        }
      }
      if (!owner) continue;
      const info = routerPrefixes.get(owner);
      if (!info) continue;
      if (!info.literal) {
        route.prefixUnresolved = true;
        route.prefixEvidence = [
          { path: facts.path, startLine: info.line, endLine: info.line },
          route.span,
        ];
        continue;
      }
      if (info.prefix) route.path = joinRoute(info.prefix, route.path);
    }
    return;
  }

  const registerBlocks: { start: number; end: number; prefix: string; literal: boolean; line: number }[] = [];
  for (const match of source.matchAll(/\.register\s*\(/g)) {
    const start = match.index ?? 0;
    const slice = source.slice(start, start + 800);
    const prefix = namedStringArg(slice, "prefix");
    const hasPrefixKey = /\bprefix\s*:/.test(slice);
    const line = lineOfIndex(source, start);
    const fnStart = source.indexOf("{", start);
    if (fnStart < 0) continue;
    const fnEnd = matchingBrace(source, fnStart);
    registerBlocks.push({
      start: lineOfIndex(source, fnStart),
      end: lineOfIndex(source, fnEnd),
      prefix: prefix ?? "",
      literal: prefix !== null || !hasPrefixKey,
      line,
    });
  }
  const useMounts: { prefix: string; line: number }[] = [];
  for (const match of source.matchAll(/\.use\(\s*['"]([^'"]+)['"]\s*,/g)) {
    useMounts.push({ prefix: match[1] ?? "", line: lineOfIndex(source, match.index ?? 0) });
  }
  const honoMounts: { prefix: string; line: number }[] = [];
  for (const match of source.matchAll(/\.route\(\s*['"]([^'"]+)['"]\s*,/g)) {
    honoMounts.push({ prefix: match[1] ?? "", line: lineOfIndex(source, match.index ?? 0) });
  }
  const base = source.match(/\.basePath\(\s*['"]([^'"]+)['"]\s*\)/);
  for (const route of facts.routes) {
    const block = registerBlocks.find((b) => route.span.startLine >= b.start && route.span.startLine <= b.end);
    if (block) {
      if (!block.literal) {
        route.prefixUnresolved = true;
        route.prefixEvidence = [
          { path: facts.path, startLine: block.line, endLine: block.line },
          route.span,
        ];
      } else if (block.prefix) {
        route.path = joinRoute(block.prefix, route.path);
      }
    }
    if (base?.[1]) route.path = joinRoute(base[1], route.path);
    if (honoMounts.length === 1 && honoMounts[0]?.prefix) {
      route.path = joinRoute(honoMounts[0].prefix, route.path);
    }
    if (useMounts.length === 1 && useMounts[0]?.prefix) {
      route.path = joinRoute(useMounts[0].prefix, route.path);
    }
  }
}

function namedStringArg(text: string, name: string): string | null {
  const match = text.match(new RegExp(`${name}\\s*[:=]\\s*['"]([^'"]+)['"]`));
  return match?.[1] ?? null;
}

function joinRoute(prefix: string, path: string): string {
  const left = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  const right = path.startsWith("/") ? path : `/${path}`;
  if (right === "/") return left ? `${left}/` : "/";
  return `${left}${right}`;
}

function lineOfIndex(source: string, index: number): number {
  return source.slice(0, index).split(/\n/).length;
}

function matchingBrace(source: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return source.length - 1;
}

function notePyClass(node: Node, path: string, facts: FileFacts): void {
  const bases = node.childForFieldName("superclasses")?.text ?? "";
  const name = node.childForFieldName("name")?.text ?? "";
  if (bases.includes("table=True") || /\bBase\b/.test(bases)) {
    facts.stores.push({
      name,
      kind: "sqlalchemy",
      access: "define",
      token: name,
      span: spanOf(path, node),
    });
  }
}
