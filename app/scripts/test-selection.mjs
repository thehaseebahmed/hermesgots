/** A list's selection as rules: picks, keys across bots, the side-by-side runner and its words. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  added,
  byBot,
  counted,
  eachSideBySide,
  keyParts,
  pickKey,
  refusedWords,
  toggled,
} from "../src/lib/selection.ts"

test("a tap toggles a row, and a hold only ever adds it", () => {
  assert.deepEqual(toggled(["a"], "b"), ["a", "b"])
  assert.deepEqual(toggled(["a", "b"], "a"), ["b"])
  assert.deepEqual(added(["a"], "a"), ["a"])
  assert.deepEqual(added(["a"], "b"), ["a", "b"])
})

test("a key names its bot, so a pick across bots splits by host in the order it was made", () => {
  const keys = [pickKey("bot1", "r1"), pickKey("bot2", "r2"), pickKey("bot1", "r3")]
  assert.deepEqual(keyParts(keys[1]), { botId: "bot2", id: "r2" })
  assert.deepEqual(
    [...byBot(keys)],
    [
      ["bot1", ["r1", "r3"]],
      ["bot2", ["r2"]],
    ],
  )
})

test("a batch says nothing when every row landed, and one count when some did not", () => {
  assert.equal(refusedWords(0, "delete", "routine"), "")
  assert.equal(refusedWords(1, "delete", "routine"), "Couldn’t delete 1 routine. Try again.")
  assert.equal(refusedWords(3, "disband", "room"), "Couldn’t disband 3 rooms. Try again.")
  assert.equal(counted(2, "mission"), "2 missions")
})

test("rows run a few side by side, and a refusal or a throw is a failed row, not a stop", async () => {
  let running = 0
  let most = 0
  const failed = await eachSideBySide(
    [1, 2, 3, 4, 5, 6, 7],
    async (n) => {
      running += 1
      most = Math.max(most, running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running -= 1
      if (n === 2) throw new Error("refused")
      return n !== 5
    },
    3,
  )
  assert.equal(most, 3)
  assert.deepEqual(failed.sort(), [2, 5])
})
