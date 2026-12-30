import assert from "node:assert/strict"
import test from "node:test"

import { modelSuffixes, trimModelName } from "../src/lib/model-name.ts"

test("a model name trims from the start one slash segment at a time", () => {
  const name = "litellm/anthropic/claude-sonnet-5.5"
  assert.deepEqual(modelSuffixes(name), [name, "anthropic/claude-sonnet-5.5", "claude-sonnet-5.5"])
  const widths = [320, 240, 140]
  assert.equal(trimModelName(name, widths, 340), name)
  assert.equal(trimModelName(name, widths, 320), name, "an exact fit keeps the whole name")
  assert.equal(trimModelName(name, widths, 300), "anthropic/claude-sonnet-5.5")
  assert.equal(trimModelName(name, widths, 200), "claude-sonnet-5.5")
  assert.equal(trimModelName(name, widths, 40), "claude-sonnet-5.5")
})

test("a model name with no slash stays whole", () => {
  const name = "claude-sonnet-5.5"
  assert.deepEqual(modelSuffixes(name), [name])
  assert.equal(trimModelName(name, [140], 200), name)
  assert.equal(trimModelName(name, [140], 40), name)
})

test("an unmeasured name stays whole", () => {
  const name = "litellm/anthropic/claude-sonnet-5.5"
  assert.equal(trimModelName(name, [], 0), name)
})
