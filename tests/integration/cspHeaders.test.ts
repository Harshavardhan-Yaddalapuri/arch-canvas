import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const dist = join(root, "dist");

function metaCsp(html: string): string {
  const match = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
  if (!match?.[1]) throw new Error("missing meta CSP");
  return match[1];
}

function headersCsp(text: string): string {
  const match = text.match(/Content-Security-Policy:\s*(.+)/);
  if (!match?.[1]) throw new Error("missing _headers CSP");
  return match[1].trim();
}

describe("CSP headers", () => {
  it("ships matching CSP in dist meta, vercel.json, and _headers", () => {
    if (!existsSync(join(dist, "index.html")) || !existsSync(join(dist, "_headers")) || !existsSync(join(dist, "vercel.json"))) {
      execSync("pnpm build", { cwd: root, stdio: "inherit" });
    }
    const meta = metaCsp(readFileSync(join(dist, "index.html"), "utf8"));
    const cloudflare = headersCsp(readFileSync(join(dist, "_headers"), "utf8"));
    const vercel = JSON.parse(readFileSync(join(dist, "vercel.json"), "utf8")) as {
      headers: { headers: { key: string; value: string }[] }[];
    };
    const vercelCsp = vercel.headers[0]?.headers.find((header) => header.key === "Content-Security-Policy")?.value;
    expect(existsSync(join(dist, "_headers"))).toBe(true);
    expect(existsSync(join(dist, "vercel.json"))).toBe(true);
    expect(cloudflare).toBe(meta);
    expect(vercelCsp).toBe(meta);
  });
});
