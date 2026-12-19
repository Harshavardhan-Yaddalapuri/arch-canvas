import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";

test("malformed .excalidraw import does not throw an uncaught page error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  writeFileSync("/tmp/verify-c3-bad.excalidraw", "{not json");
  await page.getByTestId("import-scene").setInputFiles("/tmp/verify-c3-bad.excalidraw");
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
  await expect(page.getByTestId("load-status")).toHaveText("ready");
});
