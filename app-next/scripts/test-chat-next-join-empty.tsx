// A run joined before the host has written any row for it still draws its words as they come.
import assert from "node:assert/strict"
import test from "node:test"

import { initial, reduce, threadTurns } from "@/chat-next/state"

test("a run joined on an empty transcript streams its words onto a turn of its own", () => {
  let state = reduce(initial, { type: "transcript", rows: [], more: false })
  state = reduce(state, { type: "attach", run: "r1" })
  state = reduce(state, {
    type: "run",
    event: { event: "message.delta", delta: "Working on it", run_id: "r1", seq: 1 },
    at: 1,
  })
  const turns = threadTurns(state)
  assert.equal(turns.length, 1)
  assert.equal(turns[0].parts[0]?.text, "Working on it")
})
