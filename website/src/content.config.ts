import { glob } from "astro/loaders"
import { defineCollection } from "astro:content"

/**
 * The wiki's pages are the repository's own `docs/wiki/*.md`, read where they stand, so GitHub and
 * the site show the same words. `README.md` is the front page.
 */
const wiki = defineCollection({
  loader: glob({
    base: "../docs/wiki",
    pattern: "*.md",
    generateId: ({ entry }) => (entry === "README.md" ? "index" : entry.replace(/\.md$/, "")),
  }),
})

export const collections = { wiki }
