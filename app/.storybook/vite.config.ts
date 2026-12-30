import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import pkg from "../package.json" with { type: "json" }

/**
 * Storybook's own build config: React, Tailwind and the app's alias, and nothing else. The app's
 * `vite.config.ts` also carries the service worker, which doesn't belong in a component workshop.
 */
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(`${pkg.version}-storybook`),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../src") } },
})
