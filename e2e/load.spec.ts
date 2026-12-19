import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const APP = readFileSync(join(process.cwd(), "fixtures/fx-express/src/app.js"), "utf8");
const BLOCKED = ["api.github.com", "cdn.jsdelivr.net", "raw.githubusercontent.com"];

async function mockGithub(page: Page, mode: "happy" | "missing" | "rateLimited") {
  await page.route("https://api.github.com/**", async (route) => {
    const url = route.request().url();
    if (mode === "missing") {
      await route.fulfill({ status: 404, body: "missing" });
      return;
    }
    if (mode === "rateLimited") {
      await route.fulfill({
        status: 403,
        headers: { "x-ratelimit-reset": "1700000000", "x-ratelimit-remaining": "0" },
        body: "rate limited",
      });
      return;
    }
    if (url.includes("/commits")) {
      const body = url.includes("per_page=") ? [{ sha: SHA }] : { sha: SHA };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
      return;
    }
    if (url.includes("/git/trees/")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          sha: SHA,
          truncated: false,
          tree: [
            { path: "src/app.js", type: "blob", size: APP.length },
            { path: "package.json", type: "blob", size: 27 },
          ],
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: "no" });
  });
  await page.route("https://cdn.jsdelivr.net/**", async (route) => {
    const url = route.request().url();
    if (url.endsWith("package.json")) {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({ name: "fx", dependencies: { express: "4.0.0", pg: "8.0.0" } }),
      });
      return;
    }
    await route.fulfill({ status: 200, body: APP });
  });
  await page.route("https://raw.githubusercontent.com/**", async (route) => {
    await route.fulfill({ status: 200, body: APP });
  });
}

test("paste a URL renders a map and inspector SHA", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    consoleErrors.push(err.message);
  });
  await mockGithub(page, "happy");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("https://github.com/acme/demo");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  await expect(page.locator("[data-testid^='canvas-hit-']").first()).toBeVisible();
  await page.getByTestId("node-list").locator("button").first().click();
  const href = await page.getByTestId("evidence-list").locator("a").first().getAttribute("href");
  expect(href).toContain(SHA);
  expect(consoleErrors).toEqual([]);
});

test("second open of the same branch URL re-resolves once and fetches no files", async ({ page }) => {
  await mockGithub(page, "happy");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("acme/demo");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  const hits: string[] = [];
  page.on("request", (req) => {
    if (BLOCKED.some((host) => req.url().includes(host))) hits.push(req.url());
  });
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  expect(hits.filter((url) => url.includes("api.github.com"))).toHaveLength(1);
  expect(hits.some((url) => url.includes("cdn.jsdelivr.net") || url.includes("raw.githubusercontent.com"))).toBe(false);
});

test("404 shows a missing repository message", async ({ page }) => {
  await mockGithub(page, "missing");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("acme/missing");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("error");
  await expect(page.getByTestId("load-error")).toHaveText("repository is private or missing");
});

test("rate-limit shows the reset message", async ({ page }) => {
  await mockGithub(page, "rateLimited");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("acme/demo");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("error");
  await expect(page.getByTestId("load-error")).toContainText("GitHub rate limit exceeded");
});

test("collapse and expand redraws the map", async ({ page }) => {
  await mockGithub(page, "happy");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("acme/demo");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  const group = page.locator("button[data-testid^='group-']").first();
  await expect(group).toBeVisible();
  const canvas = page.locator(".excalidraw canvas").first();
  const before = await canvas.screenshot();
  await group.click();
  await expect(group).toContainText("Collapse");
  await expect(page.locator("[data-testid^='canvas-hit-module:']").first()).toBeVisible();
  const after = await canvas.screenshot();
  expect(Buffer.compare(before, after)).not.toBe(0);
});
