/**
 * The rule behind Developer Settings' **AFK** switch: whether this device draws AFK's surfaces — a
 * project's options row and its pop-up, Code's AFK pill, and a bot's Coding page. Read here as the
 * rule alone — no database, no DOM, no host — because what a screen asks is the rule's answer and not
 * its conditions.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { afkShown } from "../src/lib/afk-mode.ts"

test("AFK is off until a device turns it on", () => {
  // Off by default: a fresh install, a device that never wrote the field and a settings row from
  // before the switch all draw no AFK, and only an explicit true brings it back.
  assert.equal(afkShown(undefined), false, "no settings read at all")
  assert.equal(afkShown(null), false, "no row at all")
  assert.equal(afkShown({}), false, "a row that never wrote it")
  assert.equal(afkShown({ afk: true }), true, "a device that turned it on")
  assert.equal(afkShown({ afk: false }), false, "a device that turned it off")
})
