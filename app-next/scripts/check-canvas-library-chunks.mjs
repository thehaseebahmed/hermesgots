/**
 * Every library a canvas can ask for is a chunk of its own, and only a page that asked for it can
 * fetch it: each library's marker sits in exactly one emitted asset, that asset is reached by a
 * dynamic import from the canvas route's chunk and named by no other chunk, and the route's own
 * chunk carries none of them. Reads the build, so run it after `pnpm build`:
 *
 *   node scripts/check-canvas-library-chunks.mjs
 *
 * What it cannot prove is what a phone fetches: these are the files the build emitted, and which
 * of them a visit asks for is the other half — `pnpm e2e canvas` counts those requests.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { CANVAS_LIBRARIES } from "../src/lib/canvas-library-chunks.ts"
import { MERMAID } from "../src/lib/mermaid-chunks.ts"
import { buildOf, precachedBy, routesFor } from "./chunks.mjs"

const ASSETS = "dist/assets"
/** The host's own copy of the catalogue (`build-canvas-catalogue.mjs` writes it from the app's). */
const CARRIED = "../plugin/canvas/libraries.json"

/**
 * The string that proves an asset carries a library's own bytes, by the name a page asks with.
 *
 * The obvious marker is not always in the emitted text, so each row here is one the library's own
 * file really holds: Chart.js's UMD build ends by assigning `window.Chart`, and d3's and Day.js's
 * assign their own globals — a minified UMD never spells `Chart.register` or `d3.select`. Day.js
 * is matched by its assignment alone because `dayjs` on its own also matches the route chunk's
 * `import(\`./dayjs.min-….js\`)`, and Leaflet by the banner an unminified copy keeps, since the app
 * also bundles Leaflet for its own map (`map-surface`) and every marker of its code is in both.
 */
const MARKERS = {
  chart: "window.Chart=",
  date: ".dayjs=",
  icons: "createIcons",
  d3: ".d3=",
  alpine: "Alpine.start",
  three: "THREE.WebGLRenderer",
  // Leaflet's banner names the version it ships, which is the package's own.
  leaflet: `Leaflet ${JSON.parse(readFileSync("node_modules/leaflet/package.json", "utf8")).version}`,
}

const carried = JSON.parse(readFileSync(CARRIED, "utf8"))
const names = Object.keys(carried)
const marked = Object.keys(MARKERS)
const unmarked = names.filter((name) => !marked.includes(name))
const stale = marked.filter((name) => !names.includes(name))
assert.deepEqual(
  [...marked].sort(),
  [...names].sort(),
  `this check holds one marker for every library the host carries — ${unmarked.join(", ") || "none"} ` +
    `unmarked, ${stale.join(", ") || "none"} stale`,
)

// Deep, since the libraries sit under `CANVAS_LIBRARIES` rather than beside the app's own chunks.
const build = buildOf(ASSETS, { deep: true })
const { chunks, read, importersOf, canvasRoute, size, pathOf } = build
// Mermaid's chunks carry copies of their own (its bundle holds Day.js), which no canvas page is
// given: a library's carrier is looked for outside them.
const carriersOf = (marker) =>
  build.carriersOf(marker).filter((file) => !pathOf(file).startsWith(MERMAID))

/** The canvas route's own chunk: the one asset that draws its frame, since the route is lazy. */
const routeChunk = canvasRoute()
assert.ok(routeChunk, "one asset draws the canvas route")

const found = names.map((name) => {
  const marker = MARKERS[name]
  assert.ok(
    !read(routeChunk).includes(marker),
    `${routeChunk} is the canvas route's own chunk and carries none of ${name}`,
  )
  const carriers = carriersOf(marker)
  assert.equal(
    carriers.length,
    1,
    `${name} is carried by exactly one asset, found ${carriers.join(", ") || "none"}`,
  )
  const [chunk] = carriers
  const importers = importersOf(chunk)
  assert.equal(
    importers.length,
    1,
    `${chunk} carries ${name} and is named by one chunk, found ${importers.join(", ") || "none"}`,
  )
  assert.equal(importers[0], routeChunk, `${chunk} is reached from the canvas route's chunk`)
  assert.ok(
    read(routeChunk).includes(`import(\`./${chunk}\`)`),
    `${routeChunk} reaches ${chunk} with a dynamic import, not a static one`,
  )
  // A marker says the library is mentioned; this says the chunk holds all of it, so a chunk built
  // from the wrong entry — a shim, or a stale `generated/` — is caught rather than passed.
  const bytes = size(chunk)
  assert.ok(
    bytes >= carried[name].bytes,
    `${chunk} holds ${name} whole: ${bytes} bytes against the ${carried[name].bytes} its source is`,
  )
  return { name, chunk, bytes }
})
assert.equal(
  new Set(found.map((one) => one.chunk)).size,
  found.length,
  `each library is a chunk of its own: ${found.map((one) => `${one.name} ${one.chunk}`).join(", ")}`,
)

// Only a canvas that asks fetches a library, so nothing of them may be in what the install
// downloads: the precache once carried all of them, about 2.4 MB, to every phone that never opened
// a canvas. They live under one path, the precache skips it, and one route keeps what a canvas
// fetched so it draws again offline (ADR 0293).
const worker = readFileSync("dist/sw.js", "utf8")
const precached = precachedBy(worker)
assert.ok(precached.length > 0, "the built service worker precaches the install")
const held = chunks.filter((file) => pathOf(file).startsWith(CANVAS_LIBRARIES))
for (const { name, chunk } of found)
  assert.ok(
    pathOf(chunk).startsWith(CANVAS_LIBRARIES),
    `${name}'s chunk ${pathOf(chunk)} sits outside ${CANVAS_LIBRARIES}, so the install precaches it`,
  )
const installed = held.filter((file) => precached.includes(`/${pathOf(file)}`))
assert.deepEqual(installed, [], `nothing under ${CANVAS_LIBRARIES} is precached`)
const routes = routesFor(worker, CANVAS_LIBRARIES)
assert.equal(
  routes.length,
  1,
  `exactly one route answers ${CANVAS_LIBRARIES}, found ${routes.length}`,
)
assert.match(
  routes[0],
  /CacheFirst/,
  `the route holding ${CANVAS_LIBRARIES} answers from the cache first`,
)
const room = Number(/maxEntries:\s*(\d+)/.exec(routes[0])?.[1])
assert.ok(
  room >= held.length,
  `the route keeps every library at once: room for ${room}, and the build has ${held.length}`,
)

for (const { name, chunk, bytes } of found)
  console.log(
    `${name} lives in ${chunk} (${(bytes / 1000).toFixed(1)} kB), which only ${routeChunk} imports and the install never fetches`,
  )
console.log(
  `canvas libraries: ${found.length} chunks, each fetched only by the canvas route, ` +
    `and ${routeChunk} carries none of them`,
)
