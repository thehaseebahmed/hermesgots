import assert from "node:assert/strict"
import test from "node:test"

import {
  NO_OWNER,
  dayWords,
  groupOf,
  isAsking,
  isReady,
  meetingOf,
  meetingsOf,
  momentsOf,
  notesMarkdown,
  oneMeeting,
  stepAt,
  stepFill,
  topicsOf,
  workLine,
  workOf,
} from "../src/lib/meeting-plan.ts"

const row = (more = {}) => ({
  id: "m1",
  title: "Pricing review",
  project_id: "p1",
  kind: "audio",
  stage: "ready",
  parts: 3,
  parts_stored: 3,
  parts_done: 3,
  error: "",
  duration: 1800,
  created_at: 1,
  updated_at: 2,
  done_items: [],
  audio: true,
  ...more,
})

const notes = {
  summary: "We kept the price and moved the launch.",
  key_points: [{ text: "Churn is flat", cites: ["01:00"] }],
  decisions: [{ text: "Keep the price", cites: ["12:04", "03:00"] }],
  action_items: [
    { text: "Email the partners", owner: "Sam", cites: ["20:00"] },
    { text: "Check the numbers", owner: NO_OWNER, cites: [] },
  ],
  open_questions: [{ text: "Who owns support?", cites: [65] }],
  topics: [
    { title: "Launch", start: 600, end: 1200, summary: "Moved a week" },
    { title: "Price", start: 0, end: 600, summary: "Kept", quote: { text: "Keep it", at: 30 } },
  ],
}

test("reads a meeting row as the host sends it", () => {
  const m = meetingOf(row())
  assert.equal(m.projectId, "p1")
  assert.equal(m.audio, true)
  assert.deepEqual(m.doneItems, [])
  assert.equal(m.notes, undefined, "a list row carries no notes")
  assert.equal(meetingOf({ title: "no id" }), undefined)
  assert.equal(meetingOf(row({ stage: "odd" })).stage, "uploading")
  assert.equal(meetingOf(row({ done_items: [1, "2", 3] })).doneItems.join(), "1,3")
})

test("reads the list, and why audio can't be transcribed", () => {
  const { meetings, unavailable } = meetingsOf({
    meetings: [row(), { nope: 1 }, row({ id: "m2" })],
    unavailable: "No transcriber",
  })
  assert.deepEqual(
    meetings.map((m) => m.id),
    ["m1", "m2"],
  )
  assert.equal(unavailable, "No transcriber")
  assert.deepEqual(meetingsOf(null), { meetings: [], unavailable: "" })
})

test("reads one meeting's notes, transcript and questions", () => {
  const m = oneMeeting({
    meeting: row({
      notes,
      transcript: [
        { at: 0, text: "Hi" },
        { at: 5, text: "" },
        { at: 700, text: "Launch" },
      ],
      chat: [
        { id: "a", from: "user", text: "What did we decide?", cites: [] },
        { from: "bot", text: "To keep it", cites: ["12:04"] },
      ],
    }),
  })
  assert.equal(m.transcript.length, 2, "an empty line is dropped")
  assert.deepEqual(
    m.notes.topics.map((t) => t.title),
    ["Price", "Launch"],
    "topics come in time order",
  )
  assert.equal(m.notes.actionItems[1].owner, "", "the host's no-owner line reads as no owner")
  assert.deepEqual(m.chat[1], { id: "c1", from: "bot", text: "To keep it", cites: [724] })
  assert.equal(isAsking(m), false)
  assert.equal(isAsking({ ...m, chat: [m.chat[0]] }), true)
})

test("a meeting is ready only when written up with no error", () => {
  assert.equal(isReady(meetingOf(row())), true)
  assert.equal(isReady(meetingOf(row({ error: "Stopped" }))), false)
  assert.equal(isReady(meetingOf(row({ stage: "writing" }))), false)
})

test("each moment sits at the first second it was said", () => {
  const m = meetingOf(row({ notes }))
  const moments = momentsOf(m)
  assert.deepEqual(
    moments.map((x) => [x.k, x.at]),
    [
      ["decision", 180],
      ["todo", 1200],
      ["todo", -1],
      ["open", 65],
    ],
  )
  assert.deepEqual(
    moments.filter((x) => x.k === "todo").map((x) => [x.item, x.owner]),
    [
      [0, "Sam"],
      [1, ""],
    ],
  )
  assert.deepEqual(momentsOf(meetingOf(row())), [])
})

test("topics run to the next one's start, and hold their lines", () => {
  const m = meetingOf(
    row({
      notes,
      transcript: [
        { at: 10, text: "a" },
        { at: 650, text: "b" },
        { at: 1790, text: "c" },
      ],
    }),
  )
  const topics = topicsOf(m)
  assert.deepEqual(
    topics.map((t) => [t.t, t.s, t.e, t.lines.length]),
    [
      ["Price", 0, 600, 1],
      ["Launch", 600, 1801, 2],
    ],
  )
  assert.equal(topics[0].quote, "Keep it")
  const whole = topicsOf(meetingOf(row({ notes: { ...notes, topics: [] }, transcript: [] })))
  assert.equal(whole[0].t, "The whole meeting")
})

test("groups meetings by Monday weeks", () => {
  const now = new Date(2026, 11, 16, 9).getTime() // a Wednesday
  assert.equal(groupOf(new Date(2026, 11, 14, 8).getTime(), now), "week")
  assert.equal(groupOf(new Date(2026, 11, 13, 20).getTime(), now), "last")
  assert.equal(groupOf(new Date(2026, 11, 2).getTime(), now), "earlier")
  assert.match(dayWords(new Date(2026, 11, 16, 7).getTime(), now), /^Today at /)
  assert.match(dayWords(new Date(2026, 11, 15, 7).getTime(), now), /^Yesterday at /)
})

test("a meeting on its way names its step and part", () => {
  const transcribing = workOf(meetingOf(row({ stage: "transcribing", parts_done: 1 })))
  assert.deepEqual(transcribing, {
    stage: "transcribe",
    part: 2,
    parts: 3,
    failed: false,
    audio: true,
  })
  assert.equal(stepAt(transcribing), 1)
  assert.equal(stepFill(transcribing), 1 / 3)
  assert.equal(workLine(transcribing, "Hermes"), "Transcribing · 2 of 3")

  const stopped = workOf(meetingOf(row({ stage: "transcribing", parts_done: 1, error: "x" })))
  assert.equal(stopped.part, 2, "a stop keeps the part it stopped on")
  assert.equal(workLine(stopped, "Hermes"), "Stopped while transcribing")

  const writing = workOf(meetingOf(row({ kind: "transcript", stage: "writing", parts: 0 })))
  assert.equal(stepAt(writing), 1, "a transcript has two steps")
  assert.equal(workLine(writing, "Hermes"), "Hermes is writing it up")
  assert.equal(
    workLine(workOf(meetingOf(row({ stage: "uploading" }))), "H", 0.42),
    "Uploading · 42%",
  )
})

test("copies the notes as Markdown", () => {
  const md = notesMarkdown(meetingOf(row({ notes })))
  assert.match(md, /^# Pricing review\n\nWe kept the price/)
  assert.match(md, /## Topics\n- \*\*Price\*\* \[00:00\] Kept/)
  assert.match(md, /## Decided\n- Keep the price \[12:04, 03:00\]/)
  assert.match(md, /- Email the partners \(Sam\) \[20:00\]\n- Check the numbers\n/)
  assert.match(md, /## Left open\n- Who owns support\? \[01:05\]\n$/)
  assert.equal(notesMarkdown(meetingOf(row())), "# Pricing review\n")
})
