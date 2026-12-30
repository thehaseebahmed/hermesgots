import assert from "node:assert/strict"
import test from "node:test"

import { dataLine, fileName, importNote } from "../src/lib/canvas-transfer.ts"

const summary = (documents, bytes, maxBytes = 1e7, maxDocs = 20000) => ({
  documents,
  bytes,
  maxBytes,
  maxDocs,
})

test("the data switch says what a canvas holds before it is exported", () => {
  assert.equal(dataLine(undefined), "Checking…")
  assert.equal(dataLine(null), "Couldn't read what it holds")
  assert.equal(dataLine(summary(0, 0, 100)), "No data yet")
  assert.equal(dataLine(summary(1, 2048)), "1 document · 2 KB")
  assert.equal(
    dataLine(summary(3, 2 * 1024 * 1024, 1024 * 1024)),
    "3 documents · 2 MB, too big to import",
  )
  assert.equal(dataLine(summary(5, 2048, 1e7, 4)), "5 documents · 2 KB, too many to import")
})

test("an export is named from its title, as the host's suffix", () => {
  assert.equal(fileName("Budget — 2026!"), "budget-2026.gots-canvas.json")
  assert.equal(fileName("   "), "canvas.gots-canvas.json")
  assert.equal(fileName("é"), "canvas.gots-canvas.json")
  assert.ok(fileName("a".repeat(80)).startsWith("a".repeat(60) + ".gots"))
  assert.ok(!fileName(`${"a".repeat(59)} b`).includes("-."))
})

test("an import says something only where a declared tool has no server here", () => {
  assert.equal(importNote(null), null)
  assert.equal(importNote([]), null)
  assert.match(importNote(["notion.search"]), /notion\.search, which this bot has no server for/)
})
