/**
 * Mark as read, pressed in the Android tray: the presses the phone queued while the app was closed,
 * the latest per chat, and the notices that landed meanwhile as news of their threads.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ARRIVAL_MS, newsArrivals, latestReads } from "../src/lib/tray-reads.ts"

test("the latest press per chat is kept, and a row that isn't one is dropped", () => {
  assert.deepEqual(
    latestReads([
      { chat: "chat-1", at: 10, through: 5 },
      { chat: "chat-1", at: 30 },
      { chat: "chat-1", at: 20, through: 8 },
      { chat: "chat-2", at: 40 },
      { chat: "", at: 50 },
      { chat: "chat-3", at: -1 },
      { chat: "chat-4", at: "50" },
      { chat: 42, at: 50 },
      { chat: "a b", at: 50 },
      null,
      "chat-5",
      { chat: "chat-6", at: 60, through: "soon" },
    ]),
    [
      { chat: "chat-1", at: 30, through: 8 },
      { chat: "chat-2", at: 40 },
      { chat: "chat-6", at: 60 },
    ],
  )
  assert.deepEqual(latestReads("not a list"), [])
  assert.deepEqual(latestReads(undefined), [])
})

test("a notice that landed while the app was closed is news, and only the kinds that mean it", () => {
  const now = 10 * 24 * 60 * 60 * 1000
  assert.deepEqual(
    newsArrivals(
      [
        { session: "gots-a", at: now - 1_000, kind: "run_done" },
        { session: "gots-a", at: now - 500, kind: "question" },
        { session: "gots-b", at: now - 2_000, kind: "routine_message" },
        { session: "gots-c", at: now - 3_000, kind: "clone_failed" },
        { session: "gots-d", at: now - 4_000, kind: "approval" },
      ],
      now,
    ),
    [
      { session: "gots-a", at: now - 500, kind: "question" },
      { session: "gots-d", at: now - 4_000, kind: "approval" },
    ],
    "one arrival a chat, the latest, and never a kind no chat row dots for",
  )
})

test("an arrival too old to be news, or shapeless, is dropped", () => {
  const now = 10 * 24 * 60 * 60 * 1000
  assert.deepEqual(
    newsArrivals(
      [
        { session: "gots-old", at: now - ARRIVAL_MS - 1, kind: "run_done" },
        { session: "gots-a", at: now - ARRIVAL_MS, kind: "run_done" },
        { at: now, kind: "run_done" },
        { session: "gots-b", kind: "run_done" },
        { session: "gots/c", at: now, kind: "run_done" },
        { session: "gots-d", at: now, kind: 7 },
        "not a row",
      ],
      now,
    ),
    [{ session: "gots-a", at: now - ARRIVAL_MS, kind: "run_done" }],
    "the edge of the window is news, and nothing beyond it",
  )
  assert.deepEqual(newsArrivals(undefined), [], "a queue nothing handed over")
})
