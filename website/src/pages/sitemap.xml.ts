import type { APIRoute } from "astro"
import { readWiki } from "../lib/wiki"

/** The site's own pages and every wiki page, so a new one is found without a list to keep. */
export const GET: APIRoute = async ({ site }) => {
  const { pages } = await readWiki()
  const paths = ["/", "/community", "/screens", ...[...pages.values()].map((page) => page.href).sort()]
  const urls = paths.map((path) => `  <url><loc>${new URL(path, site)}</loc></url>`).join("\n")
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    { headers: { "Content-Type": "application/xml" } },
  )
}
