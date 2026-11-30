import { cpSync } from "node:fs";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  // The online demo (npm run build:demo) is hosted under an unknown path, so assets use relative URLs.
  base: mode === "demo" ? "./" : "/",
  build: mode === "demo" ? { outDir: "dist-demo" } : undefined,
  plugins: [
    react(),
    tailwindcss(),
    // Demo build only: copy the sample scanned pages next to the app.
    mode === "demo" && {
      name: "copy-demo-pages",
      closeBundle: () => cpSync("demo-pages", "dist-demo/demo-pages", { recursive: true }),
    },
  ],
  server: {
    port: 5173,
    // The API runs on :4000; proxying keeps cookies same-origin in development.
    proxy: { "/api": "http://localhost:4000" },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test-setup.ts"],
  },
}));
