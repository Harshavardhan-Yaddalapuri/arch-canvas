export type ParsedRepoUrl = { owner: string; repo: string; ref?: string };
export type ParseRepoUrlResult = ParsedRepoUrl | { error: string };

const OWNER_REPO = /^[A-Za-z0-9_.-]+$/;

export function parseRepoUrl(input: string): ParseRepoUrlResult {
  const raw = input.trim();
  if (raw === "") return { error: "empty" };

  const at = raw.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)@([0-9a-fA-F]{40})$/);
  if (at) {
    return { owner: at[1] as string, repo: stripGit(at[2] as string), ref: (at[3] as string).toLowerCase() };
  }

  const short = raw.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (short) {
    return { owner: short[1] as string, repo: stripGit(short[2] as string) };
  }

  let url: URL;
  try {
    const withProto = raw.includes("://") ? raw : `https://${raw}`;
    url = new URL(withProto);
  } catch {
    return { error: "invalid" };
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
    return { error: "invalid" };
  }
  const parts = url.pathname.split("/").filter((p) => p !== "");
  if (parts.length < 2) return { error: "invalid" };
  const owner = parts[0] as string;
  const repo = stripGit(parts[1] as string);
  if (!OWNER_REPO.test(owner) || !OWNER_REPO.test(repo)) return { error: "invalid" };
  if (parts.length === 2) return { owner, repo };
  if (parts[2] === "tree" && parts.length >= 4) {
    let ref: string;
    try {
      ref = parts
        .slice(3)
        .map((part) => decodeURIComponent(part))
        .join("/");
    } catch {
      return { error: "invalid" };
    }
    if (ref === "") return { error: "invalid" };
    return { owner, repo, ref };
  }
  return { error: "invalid" };
}

function stripGit(repo: string): string {
  return repo.endsWith(".git") ? repo.slice(0, -4) : repo;
}
