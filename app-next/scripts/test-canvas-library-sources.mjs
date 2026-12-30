/**
 * The libraries a canvas may ask for by name, as a rule: what a page asked for is fetched and
 * nothing else, once, and one that fails to arrive is that library absent rather than a page that
 * draws nothing. The catalogue is the same seven names the plugin refuses a canvas write by.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { CATALOGUE, LIBRARIES } from "../src/lib/canvas-catalogue.ts"
import { LIBRARY_SOURCES, loadLibraries } from "../src/lib/canvas-library-sources.ts"

const source = readFileSync(
  new URL("../src/lib/canvas-library-sources.ts", import.meta.url),
  "utf8",
)

/** The module's code: a comment saying a source is read as `?raw` is prose, and no import. */
const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

test("the catalogue names the same libraries the plugin refuses writes by", () => {
  const carried = JSON.parse(
    readFileSync(new URL("../../plugin/canvas/libraries.json", import.meta.url), "utf8"),
  )
  assert.deepEqual(
    LIBRARIES,
    Object.keys(carried),
    "the app's catalogue and the host's refusal list are one list, in one order",
  )
  assert.deepEqual(
    CATALOGUE.map((one) => one.global),
    CATALOGUE.map((one) => carried[one.name].global),
    "and each entry names the global the host knows",
  )
})

test("no source is imported ahead of its ask", () => {
  const raws = [...code.matchAll(/\?raw/g)]
  // Every file a library is made of: its source, and the stylesheet and setup an entry may carry.
  const files = CATALOGUE.reduce(
    (count, one) => count + 1 + (one.css ? 1 : 0) + (one.setup ? 1 : 0),
    0,
  )
  assert.equal(raws.length, files, "one `?raw` per file the catalogue's libraries are made of")
  for (const raw of raws) {
    // The specifier has to be the argument of a dynamic import: a static one would be in the route's
    // own chunk, and a page opening no canvas would have paid for every library.
    const before = code.slice(0, raw.index)
    assert.match(
      before,
      /import\(\s*["'][^"')]*$/,
      `the ?raw at ${raw.index} is not inside an import(): ${before.slice(-60)}`,
    )
  }
})

test("every library the catalogue names has a thunk of its own", () => {
  assert.deepEqual(Object.keys(LIBRARY_SOURCES).sort(), [...LIBRARIES].sort())
})

/** A loader that answers the sources it was handed, and remembers every name it was asked for. */
function fake(sources) {
  const asked = []
  return {
    asked,
    load: async (name) => {
      asked.push(name)
      if (!Object.hasOwn(sources, name)) throw new Error(`this build carries no ${name}`)
      return { script: sources[name] }
    },
  }
}

test("only the names a page asked for are fetched, and each one once", async () => {
  const { asked, load } = fake({ chart: "CHART", date: "DATE" })
  const loaded = await loadLibraries(["chart", "date", "chart"], load)
  assert.deepEqual(asked, ["chart", "date"], "one fetch per name, in the order the page asked")
  assert.deepEqual(loaded, { chart: { script: "CHART" }, date: { script: "DATE" } })
})

test("a page that asks for no library fetches none of one", async () => {
  const { asked, load } = fake({})
  assert.deepEqual(await loadLibraries([], load), {})
  assert.deepEqual(asked, [], "a page asking for nothing asked for nothing")
})

test("a library that fails to arrive is that library absent", async () => {
  const { load } = fake({ chart: "CHART" })
  const loaded = await loadLibraries(["chart", "d3"], load)
  assert.deepEqual(loaded, { chart: { script: "CHART" } })
})
