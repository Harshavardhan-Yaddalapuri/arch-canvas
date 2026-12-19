import { expect, test } from "@playwright/test";

test("expanding backend puts the new modules inside the canvas viewport", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await expect(page.getByTestId("group-backend")).toHaveText("Expand backend");
  await page.getByTestId("group-backend").click();
  await expect(page.getByTestId("group-backend")).toHaveText("Collapse backend");
  await expect(page.locator("[data-testid^='canvas-hit-module:backend']").first()).toBeVisible();
  const canvas = await page.getByTestId("canvas").boundingBox();
  expect(canvas).not.toBeNull();
  const hits = page.locator("[data-testid^='canvas-hit-module:backend']");
  const count = await hits.count();
  expect(count).toBeGreaterThan(0);
  let visible = 0;
  for (let i = 0; i < count; i += 1) {
    const box = await hits.nth(i).boundingBox();
    if (!box || !canvas) continue;
    const intersects =
      box.x + box.width > canvas.x &&
      box.x < canvas.x + canvas.width &&
      box.y + box.height > canvas.y &&
      box.y < canvas.y + canvas.height;
    if (intersects) visible += 1;
  }
  expect(visible).toBeGreaterThan(0);
});
