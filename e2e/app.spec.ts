import { expect, test } from "@playwright/test";

const BLOCKED = ["api.github.com", "cdn.jsdelivr.net", "raw.githubusercontent.com"];

test("bundled maps, inspector, and repo switch", async ({ page }) => {
  const blocked: string[] = [];
  const consoleErrors: string[] = [];
  page.on("request", (req) => {
    const url = req.url();
    if (BLOCKED.some((host) => url.includes(host))) blocked.push(url);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    consoleErrors.push(err.message);
  });

  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  const nodeCount = Number(await page.getByTestId("node-count").innerText());
  expect(nodeCount).toBeGreaterThan(0);

  const store = page.locator("[data-testid^='node-store:']").first();
  await expect(store).toBeVisible();
  await store.click();
  const link = page.getByTestId("evidence-list").locator("a").first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  expect(href).toContain("a79cf1cd4c4b3884b24a9361844726736ae423fb");
  expect(href).toMatch(/#L\d+-L\d+/);

  for (const repo of ["hono", "fastify", "flask", "fastapi"]) {
    const start = Date.now();
    await page.getByLabel("bundled repo").selectOption(repo);
    await expect(page.getByTestId("load-status")).toHaveText("ready");
    await expect(page.getByTestId("node-count")).not.toHaveText("0");
    const elapsed = Date.now() - start;
    console.log(`switch ${repo} ${elapsed}ms`);
    expect(elapsed).toBeLessThanOrEqual(3000);
  }

  expect(blocked).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
