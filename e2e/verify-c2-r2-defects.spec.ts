import { expect, test, type Page } from "@playwright/test";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const APP = "export const n = 1;\n";

async function mockSlow(page: Page) {
  await page.route("https://api.github.com/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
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
          tree: [{ path: "src/late.js", type: "blob", size: APP.length }],
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: "no" });
  });
  await page.route("https://cdn.jsdelivr.net/**", async (route) => {
    await route.fulfill({ status: 200, body: APP });
  });
}

test("an invalid URL cancels an in-flight paste", async ({ page }) => {
  await mockSlow(page);
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill("acme/late");
  await page.getByTestId("load-url").click();
  await page.waitForTimeout(200);
  await page.getByLabel("repository url").fill("not a url");
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("error");
  await expect(page.getByTestId("load-error")).toContainText("invalid repository URL");
  await page.waitForTimeout(5000);
  await expect(page.getByTestId("load-status")).toHaveText("error");
  await expect(page.getByTestId("load-error")).toContainText("invalid repository URL");
});
