import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: https://esm.sh; connect-src 'self' https://api.github.com https://cdn.jsdelivr.net https://raw.githubusercontent.com https://openrouter.ai https://api.openai.com https://api.anthropic.com http://localhost:* http://127.0.0.1:* https://localhost:* https://127.0.0.1:*; worker-src 'self' blob:; object-src 'none'; base-uri 'self'";

export default defineConfig({
  plugins: [react()],
  worker: {
    format: "es",
  },
  server: {
    watch: {
      ignored: ["**/node_modules/**", "**/.git/**"],
    },
  },
  preview: {
    headers: {
      "Content-Security-Policy": CSP,
    },
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
