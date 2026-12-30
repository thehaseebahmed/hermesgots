/** Which bot a section's picker opens on: its own last pick while listed, else the list's first. */
import assert from "node:assert/strict"
import test from "node:test"

import { sectionBot } from "../src/lib/section-bot.ts"

const bot = (id, name, baseUrl = "https://a.example.com/v1") => ({ id, name, baseUrl })
// Ids and linking order both run against the names, so only the name order can pick Ava.
const bots = [bot("a", "Zed"), bot("m", "Mia"), bot("z", "Ava")]

test("a section opens on the bot it last picked", () => {
  assert.equal(sectionBot("m", bots)?.id, "m")
})

test("a section that never picked opens on the first bot its picker lists, not the first linked", () => {
  assert.equal(sectionBot(undefined, bots)?.id, "z")
})

test("a pick that is no longer listed falls back to the list's first", () => {
  assert.equal(sectionBot("gone", bots)?.id, "z")
})

test("no bots, no bot", () => {
  assert.equal(sectionBot("m", []), undefined)
})
