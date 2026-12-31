/**
 * Where a take's words land when the composer already holds words: at the caret it started from,
 * with one space either side, and with the old words keeping their ranges to be tinted.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { landDictation, oldWordsOf, planDictation } from "../src/chat-next/composer-dictation.ts"

test("words land at the caret between the old words", () => {
  const plan = planDictation("Before after", 7)
  const landed = landDictation(plan, "turn the heating down")
  assert.equal(landed.text, "Before turn the heating down after")
  assert.equal(landed.caret, "Before turn the heating down ".length)
  assert.deepEqual(oldWordsOf(plan, "turn the heating down"), [
    { start: 0, end: 7 },
    { start: 29, end: 34 },
  ])
})

test("words land at the start and the end without an extra leading or trailing space", () => {
  const start = planDictation("after", 0)
  const atStart = landDictation(start, "before")
  assert.equal(atStart.text, "before after")
  assert.equal(atStart.caret, "before ".length)

  const end = planDictation("Before", 6)
  const atEnd = landDictation(end, "after")
  assert.equal(atEnd.text, "Before after")
  assert.equal(atEnd.caret, "Before after".length)
  assert.deepEqual(oldWordsOf(end, "after"), [{ start: 0, end: 6 }])
})

test("old spaces keep the spacing and are not doubled", () => {
  const plan = planDictation("Before  after", 8)
  const landed = landDictation(plan, "now")
  assert.equal(landed.text, "Before  now after")
  assert.deepEqual(oldWordsOf(plan, "now"), [
    { start: 0, end: 8 },
    { start: 12, end: 17 },
  ])
})

test("an empty take keeps the original words and the caret where it stood", () => {
  const plan = planDictation("Before after", 7)
  const landed = landDictation(plan, "   ")
  assert.equal(landed.text, "Before after")
  assert.equal(landed.caret, 7)
  assert.deepEqual(oldWordsOf(plan, "   "), [{ start: 0, end: 12 }])
})

test("an empty field has no old words to tint", () => {
  const plan = planDictation("", null)
  assert.equal(plan.at, 0)
  assert.deepEqual(oldWordsOf(plan, ""), [])
  const landed = landDictation(plan, "hello")
  assert.equal(landed.text, "hello")
  assert.equal(landed.caret, 5)
})

test("a caret past the end clamps to the words' end", () => {
  const plan = planDictation("Before", 99)
  assert.equal(plan.at, 6)
  const landed = landDictation(plan, "after")
  assert.equal(landed.text, "Before after")
})
