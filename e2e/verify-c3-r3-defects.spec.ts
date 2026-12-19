import { expect, test } from "@playwright/test";

const SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const FILES: Record<string, string> = {
  "app/main.py":
    "API_V1_STR = '/api/v1'\nfrom fastapi import FastAPI\nfrom app.routes import login\napp = FastAPI()\napp.include_router(login.router, prefix=API_V1_STR)\n",
  "app/routes/login.py":
    "from fastapi import APIRouter\nrouter = APIRouter()\n@router.post('/login')\ndef login():\n    return {'ok': True}\n",
};

test("pasted FastAPI mount prefix is applied once", async ({ page }) => {
  await page.route("https://api.github.com/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/commits")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ sha: SHA }),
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
          tree: Object.entries(FILES).map(([path, source]) => ({
            path,
            type: "blob",
            size: source.length,
          })),
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: "no" });
  });
  await page.route("https://cdn.jsdelivr.net/**", async (route) => {
    const url = route.request().url();
    const path = Object.keys(FILES).find((item) => url.endsWith(item));
    await route.fulfill({ status: 200, body: path ? FILES[path] : "" });
  });
  await page.route("https://raw.githubusercontent.com/**", async (route) => {
    const url = route.request().url();
    const path = Object.keys(FILES).find((item) => url.endsWith(item));
    await route.fulfill({ status: 200, body: path ? FILES[path] : "" });
  });

  await page.goto("/");
  await expect(page.getByTestId("load-status")).toHaveText("ready");
  await page.getByLabel("repository url").fill(`acme/py@${SHA}`);
  await page.getByTestId("load-url").click();
  await expect(page.getByTestId("load-status")).toHaveText("ready", { timeout: 20000 });
  await expect(page.getByTestId("node-list")).toContainText("POST /api/v1/login");
  await expect(page.getByTestId("node-list")).not.toContainText("POST /api/v1/api/v1/login");
});
