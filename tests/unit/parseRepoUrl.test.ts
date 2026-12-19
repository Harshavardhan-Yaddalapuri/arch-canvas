import { describe, expect, it } from "vitest";
import { parseRepoUrl } from "../../src/parseRepoUrl.ts";

describe("parseRepoUrl", () => {
  it("accepts owner/repo", () => {
    expect(parseRepoUrl("acme/demo")).toEqual({ owner: "acme", repo: "demo" });
  });

  it("accepts https GitHub repo URLs", () => {
    expect(parseRepoUrl("https://github.com/acme/demo")).toEqual({ owner: "acme", repo: "demo" });
    expect(parseRepoUrl("https://github.com/acme/demo/")).toEqual({ owner: "acme", repo: "demo" });
    expect(parseRepoUrl("https://github.com/acme/demo.git")).toEqual({ owner: "acme", repo: "demo" });
    expect(parseRepoUrl("http://github.com/acme/demo")).toEqual({ owner: "acme", repo: "demo" });
    expect(parseRepoUrl("github.com/acme/demo")).toEqual({ owner: "acme", repo: "demo" });
  });

  it("accepts tree refs including slashes", () => {
    expect(parseRepoUrl("https://github.com/acme/demo/tree/main")).toEqual({
      owner: "acme",
      repo: "demo",
      ref: "main",
    });
    expect(parseRepoUrl("https://github.com/acme/demo/tree/feature/foo")).toEqual({
      owner: "acme",
      repo: "demo",
      ref: "feature/foo",
    });
  });

  it("accepts a 40-character commit SHA as the ref", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    expect(parseRepoUrl(`https://github.com/acme/demo/tree/${sha}`)).toEqual({
      owner: "acme",
      repo: "demo",
      ref: sha,
    });
    expect(parseRepoUrl(`acme/demo@${sha}`)).toEqual({
      owner: "acme",
      repo: "demo",
      ref: sha,
    });
  });

  it("rejects empty, non-GitHub, and incomplete input", () => {
    expect(parseRepoUrl("")).toEqual({ error: "empty" });
    expect(parseRepoUrl("   ")).toEqual({ error: "empty" });
    expect(parseRepoUrl("not a url")).toEqual({ error: "invalid" });
    expect(parseRepoUrl("https://gitlab.com/acme/demo")).toEqual({ error: "invalid" });
    expect(parseRepoUrl("https://github.com/acme")).toEqual({ error: "invalid" });
    expect(parseRepoUrl("https://github.com/acme/demo/blob/main/src/a.ts")).toEqual({
      error: "invalid",
    });
    expect(parseRepoUrl("acme")).toEqual({ error: "invalid" });
  });
});
