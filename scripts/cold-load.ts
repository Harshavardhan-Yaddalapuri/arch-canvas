import { createRepoCache } from "../src/cache.ts";
import { createLoader } from "../src/loader.ts";
import { IDBFactory } from "fake-indexeddb";

const owner = process.argv[2] ?? "fastify";
const repo = process.argv[3] ?? "fastify";
const cache = createRepoCache(new IDBFactory());
const loader = createLoader({
  fetch: globalThis.fetch.bind(globalThis),
  cache,
  now: () => Date.now(),
});
const start = Date.now();
const loaded = await loader.load(owner, repo);
const ms = Date.now() - start;
console.log(
  JSON.stringify({
    owner: loaded.owner,
    repo: loaded.repo,
    sha: loaded.sha,
    files: loaded.files.length,
    trimmed: loaded.trimmed.length,
    ms,
    date: new Date().toISOString().slice(0, 10),
  }),
);
