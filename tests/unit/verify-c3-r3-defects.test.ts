import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseFiles } from "../../src/parseFiles.ts";
import { applyMountPrefixes } from "../../src/prefixes.ts";

const files = [
  {
    path: "app/main.py",
    source:
      "API_V1_STR = '/api/v1'\nfrom fastapi import FastAPI\nfrom app.routes import login\napp = FastAPI()\napp.include_router(login.router, prefix=API_V1_STR)\n",
  },
  {
    path: "app/routes/login.py",
    source:
      "from fastapi import APIRouter\nrouter = APIRouter()\n@router.post('/login')\ndef login():\n    return {'ok': True}\n",
  },
];

describe("verify-c3-r3 defects", () => {
  it("does not prefix a FastAPI route twice when the worker batch and the caller both apply mounts", async () => {
    const once = await parseFiles(files, join(process.cwd(), "public/wasm"));
    const twice = applyMountPrefixes(once, files);
    const route = twice.flatMap((file) => file.routes).find((item) => item.method === "POST");
    expect(route?.path).toBe("/api/v1/login");
  });
});
