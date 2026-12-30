/**
 * What the wiki's pages need past Astro's own rendering. The files are written for GitHub first, so
 * this turns their links, notes and pictures into the site's, and refuses to build when a link goes
 * nowhere or a page is on no list: a wiki that lies is worse than one that doesn't build.
 */
import { getCollection, type CollectionEntry } from "astro:content"

const REPO = "https://github.com/thehaseebahmed/hermesgots"
/** Where the files sit in the repository, for links that leave the wiki. */
const HOME = "docs/wiki"

const pictures = import.meta.glob<string>("../../../docs/wiki/images/*.png", {
  eager: true,
  query: "?url",
  import: "default",
})
/** Every file a link may point at outside the wiki, so a moved one stops the build. */
const repoFiles = new Set(
  Object.keys(import.meta.glob(["../../../*.md", "../../../plugin/*.md", "../../../docs/agents/*.md"])).map((path) =>
    path.replace("../../../", ""),
  ),
)

export interface WikiPage {
  slug: string
  href: string
  title: string
  description: string
  html: string
  headings: { depth: number; slug: string; text: string }[]
  /** The page's words, for the search. */
  text: string
}

export interface WikiGroup {
  title: string
  pages: WikiPage[]
}

const hrefOf = (slug: string) => (slug === "index" ? "/wiki" : `/wiki/${slug}`)
const fileOf = (slug: string) => (slug === "index" ? "README.md" : `${slug}.md`)

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'" }
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name: string) => ENTITIES[name] ?? "")
    .replace(/\s+/g, " ")
    .replace(/ ([.,:;!?)])/g, "$1")
    .trim()

const rendered = (entry: CollectionEntry<"wiki">) => {
  if (!entry.rendered) throw new Error(`wiki: ${fileOf(entry.id)} didn't render`)
  return entry.rendered
}
const headingsOf = (entry: CollectionEntry<"wiki">) =>
  (rendered(entry).metadata?.headings ?? []) as WikiPage["headings"]

/** `chat.md#threads` as `/wiki/chat#threads`; a file elsewhere in the repository as its GitHub page. */
function link(href: string, from: string, anchors: Map<string, Set<string>>): string {
  if (/^(https?:|mailto:)/.test(href)) return href
  const [path = "", hash] = href.split("#")
  const target = path === "" ? from : path === "README.md" ? "index" : path.replace(/\.md$/, "")
  const own = anchors.get(target)
  if (own) {
    if (hash !== undefined && !own.has(hash)) throw new Error(`wiki: ${fileOf(from)} links to ${href}, which has no such heading`)
    const page = path === "" ? "" : hrefOf(target)
    return hash === undefined ? page : `${page}#${hash}`
  }
  const file = new URL(path, `https://x/${HOME}/`).pathname.slice(1)
  if (!repoFiles.has(file)) throw new Error(`wiki: ${fileOf(from)} links to ${href}, which isn't there`)
  return `${REPO}/blob/main/${file}${hash === undefined ? "" : `#${hash}`}`
}

const NOTES: Record<string, string> = {
  NOTE: "Good to know",
  TIP: "Tip",
  IMPORTANT: "Important",
  WARNING: "Careful",
}

function dress(html: string, slug: string, anchors: Map<string, Set<string>>): string {
  return html
    .replace(/(<a\b[^>]*?\bhref=")([^"]+)(")/g, (_, before: string, href: string, after: string) => {
      const to = link(href, slug, anchors)
      return `${before}${to}${after}${to.startsWith("http") ? ' rel="noreferrer"' : ""}`
    })
    .replace(/(<img\b[^>]*?\bsrc=")([^"]+)(")/g, (_, before: string, src: string, after: string) => {
      const url = pictures[`../../../docs/wiki/${src}`]
      if (!url) throw new Error(`wiki: ${fileOf(slug)} shows ${src}, which isn't there`)
      return `${before}${url}${after} loading="lazy"`
    })
    .replace(
      /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING)\]\s*([\s\S]*?)<\/blockquote>/g,
      (_, kind: string, body: string) =>
        `<aside class="wiki-note" data-kind="${kind.toLowerCase()}"><p class="wiki-note-title">${NOTES[kind]}</p><p>${body}</aside>`,
    )
    .replace(/<table>/g, '<div class="wiki-table" tabindex="0"><table>')
    .replace(/<\/table>/g, "</table></div>")
}

let ready: Promise<{ pages: Map<string, WikiPage>; groups: WikiGroup[] }> | undefined

async function read() {
  const entries = await getCollection("wiki")
  const anchors = new Map(entries.map((entry) => [entry.id, new Set(headingsOf(entry).map((h) => h.slug))]))
  const pages = new Map<string, WikiPage>()
  for (const entry of entries) {
    const { html } = rendered(entry)
    const headings = headingsOf(entry)
    const title = headings.find((h) => h.depth === 1)?.text
    if (!title) throw new Error(`wiki: ${fileOf(entry.id)} has no title`)
    pages.set(entry.id, {
      slug: entry.id,
      href: hrefOf(entry.id),
      title,
      description: plain(/<p>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? title),
      html: dress(html, entry.id, anchors),
      headings,
      text: plain(html),
    })
  }

  // The front page's own lists are the menu, so a page is listed once.
  const groups: WikiGroup[] = []
  const front = rendered(entries.find((entry) => entry.id === "index")!).html
  for (const part of front.split(/<h2\b/).slice(1)) {
    const group: WikiGroup = { title: plain(`<h2${part.slice(0, part.indexOf("</h2>"))}`), pages: [] }
    for (const [, slug] of part.matchAll(/<li>\s*<a\b[^>]*?\bhref="([^"#]+)\.md"/g)) {
      const page = pages.get(slug!)
      if (page) group.pages.push(page)
    }
    groups.push(group)
  }
  const listed = new Set(groups.flatMap((group) => group.pages.map((page) => page.slug)))
  const lost = [...pages.keys()].filter((slug) => slug !== "index" && !listed.has(slug))
  if (lost.length) throw new Error(`wiki: README.md doesn't list ${lost.map(fileOf).join(", ")}`)
  return { pages, groups }
}

/** Every page, and the menu they sit in. Read once a build; again on each request in dev. */
export const readWiki = () => (import.meta.env.DEV ? read() : (ready ??= read()))

export const editUrl = (slug: string) => `${REPO}/edit/main/${HOME}/${fileOf(slug)}`
