/**
 * A chat's line, decided once (ADR 0196, G3): the host's sentence first and alone, then the words
 * the thread's own row is showing, then what the screen says when nothing is live.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { barLine, threadLineFor } from "../src/lib/bar-line.ts"
import {
  THINKING_ACTIVITY,
  WAITING_FOR_APPROVAL,
  WRITING_ACTIVITY,
  describeActivity,
  replyActivity,
} from "../src/lib/format.ts"
import { activityOf } from "../src/lib/tools.ts"

/** A thread's decided line, as the thread hands it over. */
const line = (text, count = "none") => ({
  line: { ...(text ? { text } : {}), count, countLoader: false },
  seed: "c-1",
})
/** The rule as a screen asks it, with whatever the case under test changes. */
const at = (over) => barLine({ away: false, online: true, ...over })

test("away is the whole line, and the device's own answer is the one it uses", () => {
  const live = { thread: line(WRITING_ACTIVITY), rest: "Online" }
  assert.deepEqual(at({ away: true, online: true, ...live }), {
    words: "Host unreachable",
    away: true,
  })
  assert.deepEqual(at({ away: true, online: false, ...live }), { words: "You're offline", away: true })
})

test("the thread's word is the line while it has words, dressed as the reply's foot dresses it", () => {
  assert.deepEqual(at({ thread: line(WRITING_ACTIVITY), rest: "Online" }), {
    words: WRITING_ACTIVITY,
    kind: "writing",
  })
  assert.deepEqual(at({ thread: line(THINKING_ACTIVITY) }), {
    words: THINKING_ACTIVITY,
    kind: "thinking",
  })
})

test("a line that says only a count has no words, so it falls through to the rest", () => {
  assert.deepEqual(at({ thread: line(undefined, "alone"), rest: "Online" }), { words: "Online" })
  assert.equal(at({ thread: line(undefined, "alone") }), undefined)
})

test("a wait stands as written: the two activity lines are the only ones that rotate", () => {
  assert.deepEqual(at({ thread: line(WAITING_FOR_APPROVAL) }), { words: WAITING_FOR_APPROVAL })
})

test("a pending approval is worded once, whichever screen's rule words the line", () => {
  // The thread's own line is decided from `describeActivity` on one screen and `replyActivity` on
  // the other; a pending approval must read the same on both, and as the reply's foot words it.
  const pending = {
    role: "assistant",
    status: "streaming",
    content: "",
    approval: { runId: "r-1", description: "Read parse.ts", choices: ["once"], requestedAt: 1 },
  }
  assert.equal(replyActivity(pending), WAITING_FOR_APPROVAL)
  assert.equal(
    describeActivity(pending),
    WAITING_FOR_APPROVAL,
    "one pending approval cannot be a sentence on one screen and a fragment on the other",
  )
})

test("presence is the line when nothing is live, and nothing at all when none answers", () => {
  assert.deepEqual(at({ rest: "Last seen 2 hr. ago" }), { words: "Last seen 2 hr. ago" })
  assert.equal(at({}), undefined)
})

test("a thread with no reply to speak for it still hands the count its own row", () => {
  // The reader's own message is last, and two subagents are at work: ADR 0076's count stands alone on
  // the thread's own row, so the bar over it is handed that row rather than nothing (it has no words,
  // so `barLine` falls through to the rest).
  const user = { id: "m-1", conversationId: "c-1", role: "user", content: "Go", status: "done" }
  assert.deepEqual(threadLineFor([user], 2, "c-1"), {
    line: { count: "alone", countLoader: false },
    seed: "c-1",
  })
  assert.equal(threadLineFor([], 0, "c-1"), undefined, "and nothing at all when nothing runs")
})

test("a reply running a call is said by its row, not by the thread's line", () => {
  // The run's call has its own row under the reply, and that row says what it is doing by pulsing its
  // words (ADR 0092). A line over it saying the same call in a spinner and a sentence is the same fact
  // drawn twice on one reply, so the thread hands the bar nothing (ADR 0218).
  const running = {
    id: "m-3",
    conversationId: "c-1",
    role: "assistant",
    content: "",
    status: "streaming",
    tools: [{ toolCallId: "t-1", tool: "browser_exec", status: "running", startedAt: 1 }],
  }
  assert.equal(threadLineFor([running], 0, "c-1"), undefined)
  assert.equal(
    replyActivity(running),
    `${activityOf(running.tools[0])}…`,
    "the words the reply would be saying are the call's own, which its row says instead",
  )
  // A turn that has only thought is not a call: the bar goes on saying it, as it always has.
  const thinking = { ...running, tools: [], reasoning: "Let me work this out" }
  assert.equal(threadLineFor([thinking], 0, "c-1")?.line.text, THINKING_ACTIVITY)
})

test("a reply whose own row is saying what it does still words the bar", () => {
  // A thought row above the reply says it is thinking (ADR 0070), so the thread hands no line up; the
  // bar says the words the reply would be saying rather than the bot's presence, which reads as idle.
  const thinking = {
    id: "m-2",
    conversationId: "c-1",
    role: "assistant",
    content: "",
    status: "streaming",
    reasoning: "Let me work this out",
  }
  assert.deepEqual(threadLineFor([thinking], 0, "c-1"), {
    line: { text: THINKING_ACTIVITY, count: "none", countLoader: false },
    seed: "m-2",
  })
})
