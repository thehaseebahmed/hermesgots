/**
 * The share site's link previews: one 1200×630 card per mission type, saying what kind of research
 * a link opens. A messenger fetches a link without its fragment, so a preview can never show the
 * mission itself — only what the path says, which is its type. The cards are drawn here in Chromium
 * from the app's own font, colours and bots, and committed to `share-previews/`, which the share
 * build copies (`vite.share.config.ts`). Run it again when a card's words change:
 *
 *   node scripts/build-share-previews.mjs
 *
 * Playwright is not one of the app's dependencies: set `PLAYWRIGHT_MODULE` to where it is installed,
 * as the browser flows do.
 */
import { mkdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { DEFAULT_PREVIEW, SHARE_PREVIEWS } from "../share-previews/previews.mjs"

const root = path.resolve(import.meta.dirname, "..")
const out = path.join(root, "share-previews")
mkdirSync(out, { recursive: true })

const dataUrl = (file, type) => `data:${type};base64,${readFileSync(file).toString("base64")}`
const font = dataUrl(
  path.join(
    root,
    "node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2",
  ),
  "font/woff2",
)

// The light theme's tokens, read off the app's stylesheet so the cards wear its colours.
const tokens = readFileSync(path.join(root, "src/index.css"), "utf8")
  .match(/:root \{([^}]*)\}/)[1]
  .split("\n")
  .filter((line) => /^\s*--[\w-]+:/.test(line))
  .join("\n")

const page = (preview) => `<!doctype html>
<html><head><style>
@font-face { font-family: Figtree; src: url(${font}) format("woff2"); font-weight: 100 900; }
* { margin: 0; box-sizing: border-box; }
:root { ${tokens} }
body {
  width: 1200px; height: 630px; overflow: hidden; font-family: Figtree, sans-serif;
  background: linear-gradient(160deg, oklch(0.97 0.03 230) 0%, oklch(0.995 0.005 230) 60%);
  color: var(--foreground); display: flex; align-items: center; padding: 0 88px; gap: 48px;
}
.text { flex: 1; display: flex; flex-direction: column; gap: 24px; }
.brand { display: flex; align-items: center; gap: 12px; font-size: 30px; font-weight: 700; }
.mark { width: 44px; height: 44px; border-radius: 12px; background: var(--primary);
  color: var(--primary-foreground); display: grid; place-items: center; font-size: 28px; font-weight: 800; }
h1 { font-size: 80px; line-height: 1.02; font-weight: 750; letter-spacing: -0.03em; }
p { font-size: 34px; line-height: 1.3; color: var(--muted-foreground); max-width: 620px; }
.bot { width: 340px; height: 340px; image-rendering: auto; }
</style></head><body>
<div class="text">
  <div class="brand"><span class="mark">G</span>Gots</div>
  <h1>${preview.heading}</h1>
  <p>${preview.line}</p>
</div>
<img class="bot" src="${dataUrl(path.join(root, `public/bots/${preview.bot}/happy.png`), "image/png")}" />
</body></html>`

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright")
const browser = await chromium.launch()
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
for (const [type, preview] of [...Object.entries(SHARE_PREVIEWS), ["default", DEFAULT_PREVIEW]]) {
  await tab.setContent(page(preview))
  await tab.evaluate(() => document.fonts.ready)
  await tab.screenshot({ path: path.join(out, `${type}.jpg`), type: "jpeg", quality: 88 })
  console.log(`share-previews/${type}.jpg`)
}
await browser.close()
