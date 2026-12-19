import { expect, test, type Page } from "@playwright/test";

const REPOS = ["fastapi", "hono", "fastify", "flask"] as const;
const SHA: Record<(typeof REPOS)[number], string> = {
  fastapi: "a79cf1cd4c4b3884b24a9361844726736ae423fb",
  hono: "aa9467bcdbb4fc82e2b94c12d6d7cf2692c432d6",
  fastify: "af612e69ae7fcd8bdc797e53922dc11f9066e663",
  flask: "49943b5a94413a530761350f04e896f76e8d620e",
};
const BLOCKED = ["api.github.com", "cdn.jsdelivr.net", "raw.githubusercontent.com", "unpkg.com"];

async function openRepo(page: Page, repo: (typeof REPOS)[number]) {
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  if (repo !== "fastapi") {
    await page.getByLabel("bundled repo").selectOption(repo);
    await expect(page.getByTestId("load-status")).toHaveText("ready");
  }
  await expect(page.locator("[data-testid^='canvas-hit-']").first()).toBeVisible();
}

for (const repo of REPOS) {
  test(`no blocked network for ${repo}`, async ({ page }) => {
    const blocked: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (BLOCKED.some((host) => url.includes(host))) blocked.push(url);
    });
    await openRepo(page, repo);
    expect(blocked).toEqual([]);
  });

  test(`switch budget for ${repo}`, async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("load-status")).toHaveText("ready");
    await expect(page.locator("[data-testid^='canvas-hit-']").first()).toBeVisible();
    const start = Date.now();
    await page.getByLabel("bundled repo").selectOption(repo);
    await expect(page.getByTestId("load-status")).toHaveText("ready");
    await expect(page.getByTestId("node-count")).not.toHaveText("0");
    await expect(page.locator("[data-testid^='canvas-hit-']").first()).toBeVisible();
    await expect(page.getByTestId("node-list").locator("button").first()).toBeVisible();
    expect(Date.now() - start).toBeLessThanOrEqual(3000);
  });

  test(`evidence links carry the pinned SHA for ${repo}`, async ({ page }) => {
    await openRepo(page, repo);
    const nodes = page.getByTestId("node-list").locator("button");
    const nodeCount = await nodes.count();
    expect(nodeCount).toBeGreaterThan(2);
    for (const index of [0, 1, Math.min(2, nodeCount - 1)]) {
      await nodes.nth(index).click();
      const link = page.getByTestId("evidence-list").locator("a").first();
      await expect(link).toBeVisible();
      const href = await link.getAttribute("href");
      expect(href).toContain(SHA[repo]);
      expect(href).toMatch(/#L\d+-L\d+/);
    }
    const edges = page.getByTestId("edge-list").locator("button");
    const edgeCount = await edges.count();
    expect(edgeCount).toBeGreaterThan(1);
    for (const index of [0, 1]) {
      await edges.nth(index).click();
      const link = page.getByTestId("evidence-list").locator("a").first();
      await expect(link).toBeVisible();
      const href = await link.getAttribute("href");
      expect(href).toContain(SHA[repo]);
      expect(href).toMatch(/#L\d+-L\d+/);
    }
  });
}

test("canvas element click opens the inspector", async ({ page }) => {
  await openRepo(page, "fastapi");
  const hit = page.locator("[data-testid^='canvas-hit-']").first();
  await expect(hit).toBeVisible();
  await hit.click({ force: true });
  await expect(page.getByTestId("evidence-list")).toBeVisible();
});

for (const repo of REPOS) {
  test(`browser re-derive matches committed graph for ${repo}`, async ({ page }) => {
    const wasmHosts = new Set<string>();
    const consoleErrors: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (url.includes(".wasm")) wasmHosts.add(new URL(url).origin);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      consoleErrors.push(err.message);
    });
    await openRepo(page, repo);
    const start = Date.now();
    await page.getByTestId("rederive").click();
    await expect(page.getByTestId("rederive-status")).toContainText("match", { timeout: 20000 });
    const elapsed = Date.now() - start;
    console.log(`rederive ${repo} ${elapsed}ms`);
    expect([...wasmHosts]).toEqual(["http://127.0.0.1:4173"]);
    expect(consoleErrors).toEqual([]);
  });
}

test("no console errors on first paint and repo switch", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    consoleErrors.push(err.message);
  });
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  for (const repo of REPOS) {
    await page.getByLabel("bundled repo").selectOption(repo);
    await expect(page.getByTestId("load-status")).toHaveText("ready");
  }
  expect(consoleErrors).toEqual([]);
});
