// The share page is built for its own site from `vite.share.config.ts`, and it shows a
// stranger's data, so its build is held to what it promises: its own page and rules are there, its
// policy allows no other script or connection, and none of its chunks carries the app's storage, its
// keys or its sign-in — the import-graph test guards the source, this guards what was emitted.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { DEFAULT_PREVIEW, SHARE_PREVIEWS } from "../share-previews/previews.mjs"
import { shareSite } from "../src/lib/share-site.ts"

const OUT = join(import.meta.dirname, "../dist-share")
const fail = (message) => {
  console.error(`check-share-build: ${message}`)
  process.exit(1)
}

for (const file of ["share.html", "_headers", "_redirects", "favicon-96.png"])
  if (!existsSync(join(OUT, file))) fail(`dist-share/${file} is missing; run pnpm build:share`)

const headers = readFileSync(join(OUT, "_headers"), "utf8")
// Frozen here rather than read from the config it checks, so a loosened policy fails.
const POLICY = {
  "default-src": "'none'",
  "script-src": "'self'",
  "style-src": "'self' 'unsafe-inline'",
  "img-src": "'self' data: https://upload.wikimedia.org",
  "font-src": "'self'",
  "connect-src": "'self'",
  "base-uri": "'none'",
  "form-action": "'none'",
  "frame-ancestors": "'none'",
}
const policy = headers.match(/^ {2}Content-Security-Policy: (.+)$/m)?.[1]
if (!policy) fail("the page sends no policy")
const directives = Object.fromEntries(
  policy.split(";").map((part) => {
    const [name, ...values] = part.trim().split(/\s+/)
    return [name, values.join(" ")]
  }),
)
for (const [name, value] of Object.entries({ ...POLICY, ...directives }))
  if (directives[name] !== POLICY[name])
    fail(`the policy's ${name} is "${directives[name] ?? ""}", not "${POLICY[name] ?? ""}"`)
if (!/Referrer-Policy: no-referrer/.test(headers)) fail("the page must send no referrer")

const redirects = readFileSync(join(OUT, "_redirects"), "utf8")
const API = shareSite(process.env.SHARE_API_ORIGIN)
if (!API) fail("SHARE_API_ORIGIN is not set, so there is no proxy address to hold the build to")
if (!redirects.split("\n").includes(`/api/share  ${API}/.netlify/functions/share  200`))
  fail(`/api/share must proxy to ${API}'s share function`)
if (!/^\/r\/\*\s+\/share\.html\s+200$/m.test(redirects)) fail("/r/* must serve share.html")

const TYPED_PREVIEW_PAGES = Object.keys(SHARE_PREVIEWS)
// The address the page was built to name itself by, read from the same variable the build read:
// a staging build that named production's host would ship links and cards to the wrong site.
const SITE = shareSite(process.env.VITE_SHARE_URL)
if (!SITE) fail("VITE_SHARE_URL is not set, so there is no address to hold the pictures to")
for (const type of TYPED_PREVIEW_PAGES) {
  const rule = new RegExp(`^/r/${type}/\\*\\s+/${type}\\.html\\s+200$`, "m")
  const at = redirects.search(rule)
  if (at < 0) fail(`/r/${type}/* must serve ${type}.html`)
  if (at > redirects.search(/^\/r\/\*/m)) fail(`/r/${type}/* must come before /r/*`)
  if (!existsSync(join(OUT, `previews/${type}.jpg`))) fail(`previews/${type}.jpg is missing`)
}
if (!existsSync(join(OUT, "previews/default.jpg"))) fail("previews/default.jpg is missing")

const escaped = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")
const pages = [
  ["share", "default", DEFAULT_PREVIEW],
  ...TYPED_PREVIEW_PAGES.map((type) => [type, type, SHARE_PREVIEWS[type]]),
]
for (const [page, image, preview] of pages) {
  const html = readFileSync(join(OUT, `${page}.html`), "utf8")
  if (/<script(?![^>]*\bsrc=)[^>]*>/.test(html)) fail(`${page}.html carries an inline script`)
  const og = html.match(/<meta property="og:image" content="(https:\/\/[^"]+)" \/>/)?.[1]
  if (!og?.startsWith(`${SITE}/previews/`))
    fail(`${page}.html names its picture by ${og ?? "nothing"}, not ${SITE}`)
  if (!og.endsWith(`/previews/${image}.jpg`)) fail(`${page}.html must show previews/${image}.jpg`)
  const title = escaped(preview.title)
  if (!html.includes(`<title>${title}</title>`)) fail(`${page}.html must be titled "${title}"`)
  if (!html.includes(`<meta property="og:title" content="${title}" />`))
    fail(`${page}.html must carry its og:title`)
  if (!/<meta name="robots" content="noindex, nofollow" \/>/.test(html))
    fail(`${page}.html must not be indexed`)
}

const FORBIDDEN = ["indexedDB", "Dexie", "/.netlify/identity", "__SENTRY__", "prfSalt", "gots-inbox-v1"]
const assets = join(OUT, "assets")
for (const name of readdirSync(assets).filter((n) => n.endsWith(".js"))) {
  const code = readFileSync(join(assets, name), "utf8")
  for (const word of FORBIDDEN) if (code.includes(word)) fail(`assets/${name} carries ${word}`)
}
console.log("check-share-build: ok")
