/**
 * Reading a build's chunks, once: every asset's text read when it is first asked for, the entry
 * `dist/index.html` names, the assets a marker lives in, the assets that name a chunk, the canvas
 * route's own chunk, an asset's size, and a chunk's path from the build's root. Every chunk check
 * reads a build this way (`check-openui-chunks.mjs`, `check-canvas-library-chunks.mjs` and
 * `check-mermaid-chunks.mjs`), so each answer is one linear scan of the same corpus rather than a
 * fresh walk per question.
 *
 * A chunk is named by its path under `dist/assets`: the app's own chunks and the canvas's libraries
 * sit at its top level, and `deep` reads every chunk at any depth as well, which is what the
 * diagram's gate needs — mermaid's are emitted under `assets/mermaid/` (`MERMAID` in
 * `src/lib/mermaid-chunks.ts`), and a reader that saw only the top level would answer "no chunks"
 * for the half of the build that gate is about. `pathOf` spells a chunk the way the worker and the
 * routes do, from the build's root.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

/** The canvas route's own chunk, found by the attribute its frame element carries. */
const CANVAS_FRAME = "data-canvas-frame"

export function buildOf(assets = "dist/assets", { deep = false } = {}) {
  const held = new Map()
  const read = (file) => {
    if (!held.has(file)) held.set(file, readFileSync(join(assets, file), "utf8"))
    return held.get(file)
  }
  const chunks = []
  const walk = (directory, prefix) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (deep) walk(join(directory, entry.name), `${prefix}${entry.name}/`)
      } else if (entry.name.endsWith(".js")) chunks.push(`${prefix}${entry.name}`)
    }
  }
  walk(assets, "")
  const entry = readFileSync("dist/index.html", "utf8").match(/src="\/assets\/([^"]+\.js)"/)?.[1]
  const carriersOf = (marker) => chunks.filter((file) => read(file).includes(marker))
  const importersOf = (file) =>
    chunks.filter((other) => other !== file && read(other).includes(`./${file}`))
  const canvasRoute = () => chunks.find((file) => read(file).includes(CANVAS_FRAME))
  const size = (file) => statSync(join(assets, file)).size
  /** A chunk's path from the build's root — `assets/mermaid/chunk-….js` — as its URL spells it. */
  const pathOf = (file) => relative(join(assets, ".."), join(assets, file)).split("\\").join("/")
  return { chunks, read, entry, carriersOf, importersOf, canvasRoute, size, pathOf }
}

/**
 * A call's argument list, found by its own brackets: from the `(` that opens it to the `)` that
 * closes it, with the strings and the comments between stepped over, since a bracket inside one is
 * no bracket of the code. Reading the worker this way — rather than from one call's start to the
 * next one's — is what keeps a change of formatting from quietly changing what is asserted about it:
 * a route chained with commas and one ended with a semicolon read the same.
 */
function argumentsOf(source, open) {
  let depth = 0
  for (let i = open; i < source.length; i++) {
    const char = source[i]
    if (char === '"' || char === "'" || char === "`") {
      for (i += 1; i < source.length && source[i] !== char; i += 1) if (source[i] === "\\") i += 1
      continue
    }
    if (char === "/" && source[i + 1] === "/") {
      i = source.indexOf("\n", i)
      if (i < 0) return ""
      continue
    }
    if (char === "/" && source[i + 1] === "*") {
      i = source.indexOf("*/", i)
      if (i < 0) return ""
      i += 1
      continue
    }
    if (char === "(") depth += 1
    else if (char === ")" && --depth === 0) return source.slice(open + 1, i)
  }
  return ""
}

/** Every call of one name in the worker, as the text between its own parentheses. */
export function callsOf(worker, name) {
  return [...worker.matchAll(new RegExp(`\\b${name}\\(`, "g"))].map((match) =>
    argumentsOf(worker, match.index + match[0].length - 1),
  )
}

/** The paths the built worker precaches, each spelled from the site's root (`/assets/…`). */
export function precachedBy(worker) {
  return callsOf(worker, "precacheAndRoute").flatMap((manifest) =>
    [...manifest.matchAll(/url:\s*["']([^"']+)["']/g)].map(([, url]) => `/${url}`),
  )
}

/**
 * The worker's routes that answer a path under `prefix`. The path arrives in the worker as a
 * regular expression's source with its slashes escaped (`\/assets\/mermaid\/`), so each slash
 * may wear a backslash.
 */
export function routesFor(worker, prefix) {
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const path = new RegExp(prefix.split("/").filter(Boolean).map(escape).join("\\\\?/"))
  return callsOf(worker, "registerRoute").filter((route) => path.test(route))
}
