import { readFileSync } from "node:fs"
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

import { DEFAULT_PREVIEW, SHARE_PREVIEWS, type SharePreview } from "./share-previews/previews.mjs"
import { shareSite } from "./src/lib/share-site.ts"

/**
 * The share page's build: `share.html` and nothing of the app's, built into `dist-share/` for the
 * share site. It has no service worker, no Sentry and no sign-in, and its
 * Netlify rules are written into the build so the site needs no config of its own.
 *
 * `SHARE_API_ORIGIN` is the app site whose `share` function holds the sealed bytes; the share site
 * proxies `/api/share` to it, so the page's policy can allow connections to itself alone.
 * Neither address has a default: a page built without them would proxy and name its pictures
 * somewhere nothing chose, so the build stops instead.
 */
const API = shareSite(process.env.SHARE_API_ORIGIN)

/** The share site's own address, which a preview's picture is named by: a crawler wants it whole. */
const SITE = shareSite(process.env.VITE_SHARE_URL)

const unset = [!API && "SHARE_API_ORIGIN", !SITE && "VITE_SHARE_URL"].filter(Boolean)
if (unset.length)
  throw new Error(
    `The share page needs ${unset.join(" and ")}: the app site its /api/share proxies to, and the ` +
      "share site's own address (the MEMENTO_SITE_URL and SHARE_URL repository variables in CI).",
  )

/** The types a link's path can name, each with a page of its own whose preview says what it is. */
const TYPED_PREVIEW_PAGES = Object.keys(SHARE_PREVIEWS)

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

/** `text` with `pattern` replaced, or the build stops: a head that moved must not ship untagged. */
function replaced(text: string, pattern: RegExp, by: string) {
  if (!pattern.test(text))
    throw new Error(`share.html has no ${pattern.source} to put a preview in`)
  return text.replace(pattern, by)
}

/**
 * The page's head with one preview in it: its title, description and Open Graph card, its picture
 * named `image`. The content behind a link is sealed, so a crawler sees the type its path names and
 * nothing more.
 */
export function withPreview(html: string, preview: SharePreview, image: string) {
  const title = escape(preview.title)
  const description = escape(preview.description)
  const tags = [
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="Gots" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${SITE}/previews/${image}.jpg" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${title}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ")
  const titled = replaced(html, /<title>[^<]*<\/title>/, `<title>${title}</title>`)
  return replaced(
    titled,
    /<meta name="description" content="[^"]*" \/>/,
    `<meta name="description" content="${description}" />\n    ${tags}`,
  )
}

/** The page's policy: its own scripts and styles, Commons's pictures, and nothing else. */
export const SHARE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://upload.wikimedia.org",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ")

function netlifyRules(): Plugin {
  return {
    name: "gots:share-netlify-rules",
    apply: "build",
    // After the HTML plugin has emitted `share.html`, so its head can be rewritten in the bundle and
    // each type's page emitted beside it, with nothing read back off the disk.
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const page = bundle["share.html"]
        if (page?.type !== "asset") throw new Error("the share build emitted no share.html")
        const html = String(page.source)
        page.source = withPreview(html, DEFAULT_PREVIEW, "default")
        for (const type of TYPED_PREVIEW_PAGES)
          this.emitFile({
            type: "asset",
            fileName: `${type}.html`,
            source: withPreview(html, SHARE_PREVIEWS[type], type),
          })
        this.emitFile({
          type: "asset",
          fileName: "favicon-96.png",
          source: readFileSync(path.resolve(import.meta.dirname, "public/favicon-96.png")),
        })
        for (const type of [...TYPED_PREVIEW_PAGES, "default"])
          this.emitFile({
            type: "asset",
            fileName: `previews/${type}.jpg`,
            source: readFileSync(path.resolve(import.meta.dirname, `share-previews/${type}.jpg`)),
          })
        this.emitFile({
          type: "asset",
          fileName: "_redirects",
          source: [
            `/api/share  ${API}/.netlify/functions/share  200`,
            ...TYPED_PREVIEW_PAGES.map((type) => `/r/${type}/*  /${type}.html  200`),
            "/r/*  /share.html  200",
            "/  https://hermesgots.dev  302",
            "",
          ].join("\n"),
        })
        this.emitFile({
          type: "asset",
          fileName: "_headers",
          source: [
            "/*",
            `  Content-Security-Policy: ${SHARE_CSP}`,
            "  Referrer-Policy: no-referrer",
            "  X-Content-Type-Options: nosniff",
            "  X-Robots-Tag: noindex, nofollow",
            "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
            "/previews/*",
            "  Cache-Control: public, max-age=86400",
            "/assets/*",
            "  Cache-Control: public, max-age=31536000, immutable",
            "",
          ].join("\n"),
        })
      },
    },
  }
}

export default defineConfig({
  publicDir: false,
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  build: {
    outDir: "dist-share",
    emptyOutDir: true,
    rolldownOptions: { input: path.resolve(import.meta.dirname, "share.html") },
  },
  plugins: [react(), tailwindcss(), netlifyRules()],
})
