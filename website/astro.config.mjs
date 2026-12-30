import react from "@astrojs/react"
import { defineConfig } from "astro/config"

export default defineConfig({
  site: "https://hermesgots.dev",
  output: "static",
  // React only for the drawn product scenes (stageshow); the rest of the site stays static
  integrations: [react()],
  // The wiki's code blocks, in the reader's own light or dark (wiki.css)
  markdown: { shikiConfig: { themes: { light: "github-light", dark: "github-dark" } } },
  // The wiki is read from the repository's docs/wiki, one folder up from the site
  vite: { server: { fs: { allow: [".."] } } },
})
