/**
 * The rule behind Developer Settings' **Typing animation** switch: whether a reply's words are paced
 * out word by word. Read here as the rule alone — no database, no DOM, no host — because what the
 * hook asks is the rule's answer and not its conditions.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { typingShown } from "../src/lib/typing-animation.ts"

test("the typing animation is on until a device turns it off", () => {
  // On by default: the pacing is what ships, so a fresh install, a device that never wrote the field
  // and a settings row from before the switch all type, and only an explicit false stops it.
  assert.equal(typingShown(undefined), true, "no settings read at all")
  assert.equal(typingShown(null), true, "no row at all")
  assert.equal(typingShown({}), true, "a row that never wrote it")
  assert.equal(typingShown({ typingAnimation: true }), true, "a device that turned it on")
  assert.equal(typingShown({ typingAnimation: false }), false, "a device that turned it off")
})
