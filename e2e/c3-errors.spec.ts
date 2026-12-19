import { expect, test, type Page } from "@playwright/test";

async function saveFakeKey(page: Page) {
  await page.getByTestId("settings-panel").locator("summary").click();
  await page.getByTestId("provider-kind").selectOption("openai");
  await page.getByTestId("provider-key").fill("fixture-token");
  await page.getByTestId("save-settings").click();
}

async function mock(page: Page, mode: "rateLimited" | "network" | "malformed" | "turnCap" | "slow") {
  await page.route("https://api.openai.com/**", async (route) => {
    if (mode === "rateLimited") {
      await route.fulfill({ status: 429, body: "slow" });
      return;
    }
    if (mode === "network") {
      await route.abort("failed");
      return;
    }
    if (mode === "slow") {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ choices: [{ message: { role: "assistant", content: "{\"path\":[]}" } }] }),
      });
      return;
    }
    if (mode === "malformed") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                tool_calls: [{ id: "call_1", type: "function", function: { name: "explode", arguments: "{}" } }],
              },
            },
          ],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        choices: [
          {
            message: {
              role: "assistant",
              tool_calls: [
                { id: "call_1", type: "function", function: { name: "find_nodes", arguments: "{\"query\":\"login\"}" } },
              ],
            },
          },
        ],
      }),
    });
  });
}

test("429 maps to a typed error", async ({ page }) => {
  await mock(page, "rateLimited");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);
  await page.getByTestId("trace-run").click();
  await expect(page.getByTestId("trace-error")).toHaveText("provider rate limit exceeded");
});

test("network failure maps to a typed error", async ({ page }) => {
  await mock(page, "network");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);
  await page.getByTestId("trace-run").click();
  await expect(page.getByTestId("trace-error")).toHaveText("network or CORS failure");
});

test("malformed tool call maps to a typed error", async ({ page }) => {
  await mock(page, "malformed");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);
  await page.getByTestId("trace-run").click();
  await expect(page.getByTestId("trace-error")).toHaveText("malformed tool call");
});

test("turn cap maps to a typed error", async ({ page }) => {
  await mock(page, "turnCap");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);
  await page.getByTestId("trace-run").click();
  await expect(page.getByTestId("trace-error")).toHaveText("trace hit the turn cap", { timeout: 15000 });
});

test("cancel stops a running trace", async ({ page }) => {
  await mock(page, "slow");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);
  await page.getByTestId("trace-run").click();
  await page.getByTestId("trace-cancel").click();
  await expect(page.getByTestId("trace-error")).toHaveText("trace cancelled");
});
