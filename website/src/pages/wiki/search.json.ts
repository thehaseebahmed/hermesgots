import type { APIRoute } from "astro"
import { readWiki } from "../../lib/wiki"

/** What the wiki's search looks through: each page's name, headings and words. */
export const GET: APIRoute = async () => {
  const { pages, groups } = await readWiki()
  const order = groups.flatMap((group) => group.pages)
  return Response.json(
    order.map(({ slug, href, title, description, text }) => ({
      href,
      title,
      description,
      headings: pages.get(slug)!.headings.filter((h) => h.depth > 1).map((h) => [h.text, h.slug]),
      text,
    })),
  )
}
