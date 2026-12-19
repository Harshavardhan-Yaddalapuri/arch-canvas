import { writeFileSync } from "node:fs";
import { bundleDir } from "./bundle-lib.ts";
import { stableStringify } from "../src/stable.ts";

const graph = await bundleDir({
  root: "fixtures/fx-express",
  owner: "fixture",
  repo: "fx-express",
  sha: "fixture",
  wasmDir: "public/wasm",
});
writeFileSync("fixtures/fx-express.graph.json", stableStringify(graph));
