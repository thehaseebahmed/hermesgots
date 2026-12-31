/** The pure rules behind the app's in-app activity indicators: unread runs by kind and live presence. */
import assert from "node:assert/strict"
import test from "node:test"

import { livePresence, newsOf, unreadOf } from "../src/lib/attention.ts"

const NOW = new Date(2026, 11, 21, 12, 0).getTime()
const HOUR = 3_600_000

const chat = (id, extra = {}) => ({
  id,
  profileId: "p1",
  hermesSessionId: `s-${id}`,
  title: id,
  createdAt: NOW - 2 * HOUR,
  updatedAt: NOW - HOUR,
  changedAt: NOW - HOUR,
  ...extra,
})

const NO_RUNS = {
  running: new Set(),
  runs: {},
  approval: new Set(),
  waiting: {},
  subagents: {},
  waking: {},
  ended: {},
}

const runs = (extra = {}) => ({ ...NO_RUNS, ...extra })

test("unread is a run's end past the read point, never a record's clock", () => {
  const ended = chat("a", { readAt: NOW - HOUR })
  assert.equal(unreadOf(ended, runs({ ended: { "s-a": NOW - 10_000 } })), true)
  assert.equal(unreadOf(ended, runs({ ended: { "s-a": NOW - HOUR } })), false)
  assert.equal(unreadOf(ended, runs({ ended: { "s-a": NOW - 3 * HOUR } })), false)
  assert.equal(unreadOf(ended, runs()), false)
  assert.equal(
    unreadOf(chat("b", { createdAt: NOW - 1_000 }), runs({ ended: { "s-b": NOW - 2_000 } })),
    false,
    "an end before the chat existed is nothing",
  )
})

test("a resolved session keeps its dot but adds to no count until it is reopened", () => {
  const live = runs({ ended: { "s-a": NOW - 10_000 } })
  const reopened = chat("a", { projectId: "gots", readAt: NOW - HOUR })
  const resolved = { ...reopened, resolvedAt: NOW - HOUR / 2 }
  assert.equal(unreadOf(resolved, live), true)
  assert.deepEqual(newsOf([resolved], live), { threads: 0, code: 0, unread: 0 })
  assert.deepEqual(newsOf([reopened], live), { threads: 0, code: 1, unread: 1 })
})

test("news counts unread side chats and code sessions apart, and ignores what is put away", () => {
  const chats = [
    chat("side", { readAt: NOW - HOUR, ended: NOW - 10_000 }),
    chat("code", { projectId: "gots", readAt: NOW - HOUR }),
    chat("read", { readAt: NOW - 10_000 }),
    chat("room", { room: { id: "r1" }, readAt: NOW - HOUR }),
    chat("archived", { archived: true, readAt: NOW - HOUR }),
    chat("main", { main: true, readAt: NOW - HOUR }),
    chat("routine", { routine: "j1", readAt: NOW - HOUR }),
    chat("hidden", { hidden: true, readAt: NOW - HOUR }),
    chat("minted", { createdAt: NOW - HOUR, updatedAt: NOW - HOUR }),
  ]
  const live = runs({
    ended: {
      "s-side": NOW - 5_000,
      "s-code": NOW - 6_000,
      "s-read": NOW - 20_000,
      "s-room": NOW - 7_000,
      "s-archived": NOW - 8_000,
      "s-main": NOW - 9_000,
      "s-routine": NOW - 10_000,
      "s-hidden": NOW - 11_000,
      "s-minted": NOW - 12_000,
    },
  })
  const count = newsOf(chats, live)
  assert.equal(count.threads, 2, "side chat and room")
  assert.equal(count.code, 1, "only the project session")
  assert.equal(count.unread, 3)
})

test("live presence reads the host's runs, and an offline host stays offline", () => {
  assert.equal(livePresence("idle", undefined), "idle")
  assert.equal(livePresence("stuck", runs()), "stuck")
  assert.equal(livePresence("offline", runs({ running: new Set(["s1"]) })), "offline")
  assert.equal(livePresence("idle", runs({ running: new Set(["s1"]) })), "busy")
  assert.equal(livePresence("idle", runs({ subagents: { s1: 2 } })), "busy")
  assert.equal(livePresence("idle", runs({ waking: { s1: 1 } })), "busy")
  assert.equal(
    livePresence("busy", runs({ running: new Set(["s1"]), waiting: { s1: { kind: "approval" } } })),
    "waiting",
    "a question or an approval outranks work in flight",
  )
  assert.equal(
    livePresence("idle", runs({ approval: new Set(["s1"]) })),
    "waiting",
  )
  assert.equal(livePresence("busy", runs()), "idle", "a base busy with no host run is ready")
})
