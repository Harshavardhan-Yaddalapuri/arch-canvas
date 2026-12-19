import type { Node } from "web-tree-sitter";
import { langFromPath } from "../lang.ts";
import { lineSpan, walk, type ParseHandle } from "../parser.ts";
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
    let tree = handle.parse(lang, source);
    if (tree.rootNode.hasError && lang === "ts") {
      tree.delete();
      tree = handle.parse("tsx", source);
    }
    if (tree.rootNode.hasError) {
      empty.error = "syntax error";
    }
    if (lang === "python") {
      fillPython(tree.rootNode, path, source, empty);
    } else {
      fillJs(tree.rootNode, path, source, empty);
    }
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
    if (!text.trim()) continue;
    line = i + 1;
    token = text.trim().slice(0, 24);
    break;
  }
  if (token === " ") {
    token = "";
  }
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

function unquote(text: string): string {
  return text.replace(/^['"`]/, "").replace(/['"`]$/, "");
}

function fillJs(root: Node, path: string, source: string, facts: FileFacts): void {
  const framework = detectJsFramework(source, path);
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
        if (method && first && first.value.startsWith("/")) {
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
    facts.routes.push({
      method: methodRaw.toLowerCase() === "route" ? flaskMethods(text) : method,
      path: route[2] ?? "/",
      framework: methodRaw.toLowerCase() === "route" ? "flask" : framework === "flask" && methodRaw.toLowerCase() !== "route" ? "fastapi" : framework,
      token: route[2] ?? "/",
      span: spanOf(path, node),
    });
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
        startLine: node.startPosition.row + 1,
        endLine: endNode.endPosition.row + 1,
      },
    });
  }
}

function flaskMethods(text: string): string {
  const match = text.match(/methods\s*=\s*\[([^\]]+)\]/);
  if (!match?.[1]) return "GET";
  const first = match[1].match(/['"]([A-Za-z]+)['"]/);
  return (first?.[1] ?? "GET").toUpperCase();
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
