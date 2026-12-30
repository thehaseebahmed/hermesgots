/**
 * How hard a bot thinks, as the composer offers it: the ladder a reader picks from, the level a
 * stored value reads back as, the level a bot's own settings name, and the run body a pick adds —
 * one rule, so the chip, the run the driver starts and the host agree about what a level means.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  BOT_LEVEL,
  THINKING_LEVELS,
  THINKING_NOTES,
  THINKING_WORDS,
  botLevelOf,
  thinkingBody,
  thinkingOf,
} from "../src/lib/thinking-level.ts"

test("the ladder is Hermes's own, weakest first", () => {
  assert.deepEqual(THINKING_LEVELS, [
    "none",
    "minimal",
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
    "ultra",
  ])
})

test("every level has a word and a line, and a value off the ladder names nothing", () => {
  for (const level of THINKING_LEVELS) {
    assert.ok(THINKING_WORDS[level], `${level} has a word`)
    assert.ok(THINKING_NOTES[level], `${level} has a line`)
  }
  assert.equal(thinkingOf("high"), "high")
  assert.equal(thinkingOf(undefined), undefined, "a device that never picked one names no level")
  assert.equal(thinkingOf(""), undefined)
  assert.equal(thinkingOf("deeper"), undefined, "a word that names nothing")
  assert.equal(thinkingOf(7), undefined)
})

test("a bot's own level is what its settings name, and Hermes's middle when they name nothing", () => {
  assert.equal(BOT_LEVEL, "medium")
  assert.equal(botLevelOf("xhigh"), "xhigh")
  assert.equal(botLevelOf(""), "medium", "an unset effort is Hermes's own medium")
  assert.equal(botLevelOf(undefined), "medium")
  assert.equal(botLevelOf("nonsense"), "medium")
})

test("a run body carries a pick, and nothing at all when this device never made one", () => {
  assert.deepEqual(thinkingBody("high"), { model_options: { reasoning_effort: "high" } })
  assert.deepEqual(thinkingBody("none"), { model_options: { reasoning_effort: "none" } })
  assert.deepEqual(thinkingBody(undefined), {}, "a run that names no level is the body it was")
  assert.deepEqual(thinkingBody("nonsense"), {}, "a value off the ladder sends nothing")
})
