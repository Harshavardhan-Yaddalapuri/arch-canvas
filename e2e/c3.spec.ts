import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const LOGIN_EDGE = "edge:handles:module:backend/app/api/routes->route:POST /api/v1/login/access-token";
const FAKE_EDGE = "edge:does-not-exist";
const PROVIDERS = ["api.openai.com", "openrouter.ai", "api.anthropic.com", "localhost:11434", "127.0.0.1:11434"];
const BLOCKED = ["api.github.com", "cdn.jsdelivr.net", "raw.githubusercontent.com"];

async function mockOpenAi(page: Page, mode: "happy" | "unauthorized" | "rateLimited" | "network" | "malformed" | "turnCap") {
  let calls = 0;
  await page.route("https://api.openai.com/**", async (route) => {
    calls += 1;
    if (mode === "unauthorized") {
      await route.fulfill({ status: 401, body: "no" });
      return;
    }
    if (mode === "rateLimited") {
      await route.fulfill({ status: 429, body: "slow" });
      return;
    }
    if (mode === "network") {
      await route.abort("failed");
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
    if (mode === "turnCap") {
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
      return;
    }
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
                  { id: "call_1", type: "function", function: { name: "find_nodes", arguments: "{\"query\":\"login\"}" } },
                ],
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
              content: JSON.stringify({
                path: [LOGIN_EDGE, FAKE_EDGE],
                unverified: [{ from: "route:POST /api/v1/login/access-token", to: "store:User" }],
              }),
            },
          },
        ],
      }),
    });
  });
}

async function saveFakeKey(page: Page) {
  await page.getByTestId("settings-panel").locator("summary").click();
  await page.getByTestId("provider-kind").selectOption("openai");
  await page.getByTestId("provider-key").fill("fixture-token");
  await page.getByTestId("save-settings").click();
}

test("csp meta is present and first paint has no csp violations", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (msg) => {
    const text = msg.text();
    if (msg.type() === "error" || text.toLowerCase().includes("content security policy")) problems.push(text);
  });
  await page.goto("/");
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  const preview = await page.request.get("/");
  expect(preview.headers()["content-security-policy"]).toBe(csp);
  expect(csp).toContain("https://api.github.com");
  expect(csp).toContain("https://api.openai.com");
  expect(csp).toContain("http://localhost:");
  expect(csp).toContain("font-src");
  expect(csp).not.toContain("https://unpkg.com");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  expect(problems).toEqual([]);
});

test("no provider request happens before a key is entered", async ({ page }) => {
  const hits: string[] = [];
  page.on("request", (req) => {
    if (PROVIDERS.some((host) => req.url().includes(host))) hits.push(req.url());
  });
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByTestId("trace-question").fill("how does login work?");
  await page.getByTestId("trace-run").click();
  await expect(page.getByTestId("trace-error")).toHaveText("no key");
  expect(hits).toEqual([]);
});

test("trace with mocked responses animates a verified path and lists unverified hops", async ({ page }) => {
  const consoleLines: string[] = [];
  page.on("console", (msg) => consoleLines.push(msg.text()));
  await mockOpenAi(page, "happy");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);
  await page.getByTestId("trace-question").fill("how does POST login reach the handler?");
  await page.getByTestId("trace-run").click();
  await expect(page.getByTestId("trace-path")).toContainText(LOGIN_EDGE, { timeout: 15000 });
  await expect(page.getByTestId("trace-animated")).toContainText(LOGIN_EDGE);
  await expect(page.getByTestId("canvas")).toHaveAttribute("data-trace-edges", LOGIN_EDGE);
  await expect(page.getByTestId("trace-unverified")).toContainText("unverified");
  await expect(page.getByTestId("trace-unverified")).toContainText(FAKE_EDGE);
  expect(page.url()).not.toContain("fixture-token");
  expect(await page.evaluate(() => localStorage.getItem("arch-canvas:apiKey"))).toBeNull();
  expect(consoleLines.join("\n")).not.toContain("fixture-token");
});

test("forget key clears stored keys", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);
  await page.getByTestId("remember-key").check();
  await page.getByTestId("save-settings").click();
  await page.getByTestId("forget-key").click();
  expect(await page.evaluate(() => sessionStorage.getItem("arch-canvas:apiKey"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("arch-canvas:apiKey"))).toBeNull();
  await expect(page.getByTestId("key-status")).toHaveText("add your key to trace flows");
});

test("typed provider errors", async ({ page }) => {
  await mockOpenAi(page, "unauthorized");
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);
  await page.getByTestId("trace-run").click();
  await expect(page.getByTestId("trace-error")).toHaveText("provider rejected the key");
});

test("export then reopen restores the scene and inspector mapping", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await expect(page.locator("[data-testid^='canvas-hit-']").first()).toBeVisible();
  await saveFakeKey(page);
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-scene").click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).toBeTruthy();
  const body = readFileSync(path as string, "utf8");
  expect(body).toContain("excalidraw");
  expect(body).toContain("archId");
  expect(body).not.toContain("fixture-token");
  await page.getByTestId("import-scene").setInputFiles(path as string);
  await expect(page.locator("[data-testid^='canvas-hit-']").first()).toBeVisible();
  await page.getByTestId("node-list").locator("button").first().click();
  await expect(page.getByTestId("evidence-list")).toBeVisible();
});

test("importing another repo clears the previous source cache", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("bundled repo").selectOption("flask");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await expect(page.locator("[data-testid^='canvas-hit-']").first()).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("export-scene").click();
  const download = await downloadPromise;
  const flaskFile = await download.path();
  expect(flaskFile).toBeTruthy();

  await page.getByLabel("bundled repo").selectOption("fastapi");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await saveFakeKey(page);

  let toolContent = "";
  let calls = 0;
  await page.route("https://api.openai.com/**", async (route) => {
    calls += 1;
    const body = JSON.parse(route.request().postData() || "{}") as {
      messages?: { role?: string; content?: string }[];
    };
    if (calls % 2 === 1) {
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
                    id: `r${calls}`,
                    type: "function",
                    function: {
                      name: "read_span",
                      arguments: JSON.stringify({
                        path: "backend/app/api/routes/login.py",
                        start: 1,
                        end: 1,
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

  await page.getByTestId("trace-question").fill("read login source");
  await page.getByTestId("trace-run").click();
  await expect.poll(() => toolContent, { timeout: 15000 }).toContain("from datetime import timedelta");

  toolContent = "";
  await page.getByTestId("import-scene").setInputFiles(flaskFile as string);
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByTestId("trace-run").click();
  await expect.poll(() => toolContent, { timeout: 15000 }).not.toBe("");
  expect(toolContent).not.toContain("from datetime import timedelta");
  expect(toolContent).toContain("unknown path");
});

test("bundled fastapi still makes 0 unmocked network requests", async ({ page }) => {
  const hits: string[] = [];
  page.on("request", (req) => {
    const url = req.url();
    if (BLOCKED.some((host) => url.includes(host)) || PROVIDERS.some((host) => url.includes(host))) hits.push(url);
  });
  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  expect(hits).toEqual([]);
});
