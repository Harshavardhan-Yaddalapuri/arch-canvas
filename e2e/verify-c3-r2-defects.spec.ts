import { expect, test } from "@playwright/test";

test("bundled re-derive status is match, not mismatch", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByTestId("rederive").click();
  await expect(page.getByTestId("rederive-status")).toHaveText(/^match /, { timeout: 20000 });
});

test("trace read_span returns bundled Python source, not the SPA HTML fallback", async ({ page }) => {
  let toolContent = "";
  let calls = 0;
  await page.route("https://api.openai.com/**", async (route) => {
    calls += 1;
    const body = JSON.parse(route.request().postData() || "{}") as {
      messages?: { role?: string; content?: string }[];
    };
    if (calls === 1) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                tool_calls: [
                  {
                    id: "r1",
                    type: "function",
                    function: {
                      name: "read_span",
                      arguments: JSON.stringify({
                        path: "backend/app/api/routes/login.py",
                        start: 1,
                        end: 3,
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      });
      return;
    }
    const tool = (body.messages ?? []).find((message) => message.role === "tool");
    toolContent = tool?.content ?? "";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        choices: [{ message: { role: "assistant", content: "{\"path\":[]}" } }],
      }),
    });
  });

  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByTestId("settings-panel").locator("summary").click();
  await page.getByTestId("provider-kind").selectOption("openai");
  await page.getByTestId("provider-key").fill("fixture-token");
  await page.getByTestId("save-settings").click();
  await page.getByTestId("trace-question").fill("read login source");
  await page.getByTestId("trace-run").click();
  await expect.poll(() => toolContent, { timeout: 15000 }).not.toBe("");
  expect(toolContent).not.toContain("<!doctype html>");
  expect(toolContent.toLowerCase()).toMatch(/fastapi|apirouter|login/);
});
