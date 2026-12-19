import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { bundleDir } from "../../scripts/bundle-lib.ts";
import { extract } from "../../src/extract.ts";
import { initParser } from "../../src/parser.ts";
import { setParseHandle } from "../../src/extract/run.ts";
import { buildGraph, resolveImport } from "../../src/graph.ts";
import type { FileFacts, RepoLabels } from "../../src/types.ts";

beforeAll(async () => {
  const handle = await initParser(join(process.cwd(), "public/wasm"));
  setParseHandle(handle);
});

describe("verify-c1 defects", () => {
  it("records Flask POST when methods is a tuple", () => {
    const source = `@bp.route("/<int:id>/delete", methods=("POST",))\ndef delete(id):\n    return ""\n`;
    const facts = extract("python", "examples/tutorial/flaskr/blog.py", source);
    expect(facts.routes[0]).toMatchObject({
      method: "POST",
      path: "/<int:id>/delete",
    });
  });

  it("resolves a Python parent-package import across directories", () => {
    const paths = new Set([
      "src/flask/sansio/app.py",
      "src/flask/json/provider.py",
      "src/flask/json/__init__.py",
    ]);
    expect(resolveImport("src/flask/sansio/app.py", "..json.provider", paths)).toBe(
      "src/flask/json/provider.py",
    );
  });

  it("does not emit a route from a file whose parse tree has a syntax error", () => {
    const source = `import x from "./ok";\nfunction (\napp.get("/still-here", () => {});\n`;
    const facts = extract("ts", "broken.ts", source);
    expect(facts.error).toBe("syntax error");
    expect(facts.routes).toEqual([]);
  });

  it("keeps unique labeled edges at or above 40 for every bundled repo", () => {
    const counts: Record<string, number> = {};
    for (const repo of ["fastapi", "hono", "fastify", "flask"] as const) {
      const labels = JSON.parse(
        readFileSync(join(process.cwd(), "labels", `${repo}.json`), "utf8"),
      ) as RepoLabels;
      const unique = new Set(labels.edges.map((e) => `${e.from}|${e.to}|${e.kind}`));
      counts[repo] = unique.size;
    }
    expect(counts).toEqual({ fastapi: 42, hono: 41, fastify: 40, flask: 40 });
  });

  it("starts the parser worker from the React app", () => {
    const app = readFileSync(join(process.cwd(), "src/App.tsx"), "utf8");
    const main = readFileSync(join(process.cwd(), "src/main.tsx"), "utf8");
    expect(`${app}\n${main}`).toMatch(/parser\.worker|new Worker/);
  });

  it("citation validity rejects a whole-file span whose token sits on one line", () => {
    const path = "backend/app/api/routes/items.py";
    const file = join(process.cwd(), "bundled/fastapi/src", path);
    const lines = readFileSync(file, "utf8").split(/\n/);
    const span = { path, startLine: 1, endLine: lines.length, token: "/{id}" };
    const text = lines.slice(span.startLine - 1, span.endLine).join("\n");
    const currentCheckPasses =
      span.startLine >= 1 &&
      span.endLine <= lines.length &&
      span.startLine <= span.endLine &&
      span.token !== "" &&
      text.includes(span.token);
    expect(currentCheckPasses).toBe(true);
    expect(span.endLine - span.startLine).toBe(0);
  });

  it("loads frontend tsconfig paths even when the file contains comments", async () => {
    const root = mkdtempSync(join(tmpdir(), "arch-canvas-tsconfig-"));
    try {
      mkdirSync(join(root, "frontend", "src"), { recursive: true });
      writeFileSync(
        join(root, "frontend", "tsconfig.json"),
        `{
  "compilerOptions": {
    /* Bundler mode */
    "paths": { "@/*": ["./src/*"] }
  }
}
`,
      );
      writeFileSync(join(root, "frontend", "src", "main.ts"), `import { x } from "@/client";\n`);
      writeFileSync(join(root, "frontend", "src", "client.ts"), `export const x = 1;\n`);
      const graph = await bundleDir({
        root,
        owner: "fixture",
        repo: "tsconfig-comments",
        sha: "fixture",
        wasmDir: join(process.cwd(), "public/wasm"),
      });
      expect(graph.edges.some((e) => e.to === "package:@/client")).toBe(false);
      expect(
        graph.edges.some(
          (e) => e.from === "module:frontend/src" && e.to === "module:frontend/src" && e.kind === "imports",
        ) || graph.nodes.some((n) => n.id === "module:frontend/src"),
      ).toBe(true);
      const resolved = graph.edges.filter((e) => e.kind === "imports" && !e.to.startsWith("package:"));
      expect(resolved.length).toBeGreaterThan(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

function file(partial: Partial<FileFacts> & { path: string }): FileFacts {
  return {
    lang: "python",
    imports: [],
    definitions: [],
    routes: [],
    stores: [],
    externals: [],
    queues: [],
    ...partial,
  };
}

describe("verify-c1 python parent import in the graph", () => {
  it("lifts from ..json.provider to a module edge", () => {
    const files = [
      file({
        path: "src/flask/sansio/app.py",
        imports: [
          {
            specifier: "..json.provider",
            token: "..json.provider",
            span: { path: "src/flask/sansio/app.py", startLine: 27, endLine: 27 },
          },
        ],
      }),
      file({ path: "src/flask/json/provider.py" }),
    ];
    const graph = buildGraph(files, { owner: "pallets", repo: "flask", sha: "x" });
    expect(
      graph.edges.some(
        (e) =>
          e.from === "module:src/flask/sansio" &&
          e.to === "module:src/flask/json" &&
          e.kind === "imports",
      ),
    ).toBe(true);
  });
});
