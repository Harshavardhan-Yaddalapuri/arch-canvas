import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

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
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
