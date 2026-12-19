import { expect, test, type Page } from "@playwright/test";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const APP = "export const n = 1;\n";
const LIB = "export const m = 2;\n";

async function mockDemo(page: Page) {
  await page.route("https://api.github.com/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/commits")) {
      const body = url.includes("per_page=") ? [{ sha: SHA }] : { sha: SHA };
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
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
            { path: "lib/util.js", type: "blob", size: LIB.length },
            { path: "package.json", type: "blob", size: 27 },
            { path: "src/huge.js", type: "blob", size: 1_000_001 },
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
        body: JSON.stringify({ name: "fx", dependencies: { express: "4.0.0" } }),
      });
      return;
    }
    if (url.includes("lib/util.js")) {
      await route.fulfill({ status: 200, body: LIB });
      return;
    }
    await route.fulfill({ status: 200, body: APP });
  });
  await page.route("https://raw.githubusercontent.com/**", async (route) => {
    await route.fulfill({ status: 200, body: APP });
  });
}

test("expanding a group redraws the Excalidraw canvas", async ({ page }) => {
  await mockDemo(page);
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("acme/demo");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  await expect(page.getByTestId("group-src")).toHaveText("Expand src");
  const canvas = page.locator(".excalidraw canvas").first();
  await expect(canvas).toBeVisible();
  const before = await canvas.screenshot();
  await page.getByTestId("group-src").click();
  await expect(page.getByTestId("group-src")).toHaveText("Collapse src");
  await expect(page.locator("[data-testid='canvas-hit-module:src']")).toBeVisible();
  const after = await canvas.screenshot();
  expect(Buffer.compare(before, after)).not.toBe(0);
});

test("second open of a trimmed repo still shows the trimmed notice", async ({ page }) => {
  await mockDemo(page);
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("acme/demo");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  await expect(page.getByTestId("trimmed-notice")).toHaveText("trimmed 1 files");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  await expect(page.getByTestId("trimmed-notice")).toHaveText("trimmed 1 files");
});

test("a slower earlier paste does not overwrite a newer map", async ({ page }) => {
  await page.route("https://api.github.com/**", async (route) => {
    const url = route.request().url();
    const slow = url.includes("/acme/slow/");
    if (slow) await new Promise((resolve) => setTimeout(resolve, 2500));
    const sha = slow ? "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" : "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    if (url.includes("/commits")) {
      const body = url.includes("per_page=") ? [{ sha }] : { sha };
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
      return;
    }
    if (url.includes("/git/trees/")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          sha,
          truncated: false,
          tree: [{ path: slow ? "src/slow.js" : "src/fast.js", type: "blob", size: 24 }],
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: "no" });
  });
  await page.route("https://cdn.jsdelivr.net/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/acme/slow/")) await new Promise((resolve) => setTimeout(resolve, 2500));
    const body = url.includes("slow.js") ? "export const slow = 1;\n" : "export const fast = 1;\n";
    await route.fulfill({ status: 200, body });
  });
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("acme/slow");
  await page.getByTestId("load-url").click();
  await page.waitForTimeout(150);
  await page.getByLabel("repository url").fill("acme/fast");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  await page.waitForTimeout(10000);
  await page.getByTestId("node-list").locator("button").first().click();
  const href = await page.getByTestId("evidence-list").locator("a").first().getAttribute("href");
  expect(href).toContain("/acme/fast/");
  expect(href).toContain("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
});
