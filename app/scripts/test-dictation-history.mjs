/** The History section's own rules: day grouping and labels, the sheet's texts, and its small words. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  byDay,
  dayLabel,
  HISTORY_PAGE,
  orderOf,
  spokenLabel,
  textsOf,
  tidiedLine,
  transcriberOf,
  wordsLabel,
} from "../src/lib/dictation-history.ts"

const now = new Date(2026, 11, 17, 12, 0, 0).getTime()

test("history loads 25 rows a page", () => {
  assert.equal(HISTORY_PAGE, 25)
})

test("days are named Today, Yesterday, then the day and month", () => {
  assert.equal(dayLabel(new Date(2026, 11, 17, 8, 0).getTime(), now, "en"), "Today")
  assert.equal(dayLabel(new Date(2026, 11, 16, 23, 30).getTime(), now, "en"), "Yesterday")
  assert.equal(dayLabel(new Date(2026, 11, 15, 10, 0).getTime(), now, "en"), "Dec 15")
  assert.equal(dayLabel(new Date(2026, 11, 14, 10, 0).getTime(), now, "en"), "Dec 14")
  assert.equal(dayLabel(new Date(2025, 11, 15, 10, 0).getTime(), now, "en"), "Dec 15, 2025")
})

test("rows group under their day, in the order they arrive", () => {
  const rows = [
    {
      id: "a",
      at: new Date(2026, 11, 17, 9, 0).getTime(),
      seenAt: 0,
      words: 2,
      ms: 100,
      text: "a",
    },
    {
      id: "b",
      at: new Date(2026, 11, 16, 9, 0).getTime(),
      seenAt: 0,
      words: 2,
      ms: 100,
      text: "b",
    },
    {
      id: "c",
      at: new Date(2026, 11, 16, 8, 0).getTime(),
      seenAt: 0,
      words: 2,
      ms: 100,
      text: "c",
    },
    {
      id: "d",
      at: new Date(2026, 11, 15, 8, 0).getTime(),
      seenAt: 0,
      words: 2,
      ms: 100,
      text: "d",
    },
  ]
  const groups = byDay(rows, now, "en")
  assert.deepEqual(
    groups.map((one) => [one.label, one.rows.map((row) => row.id)]),
    [
      ["Today", ["a"]],
      ["Yesterday", ["b", "c"]],
      ["Dec 15", ["d"]],
    ],
  )
})

test("a row is placed by its host clock when it has one", () => {
  const at = new Date(2026, 11, 15, 9, 0).getTime()
  const seenAt = new Date(2026, 11, 17, 9, 0).getTime()
  assert.equal(orderOf({ at, seenAt }), seenAt)
  assert.equal(orderOf({ at, seenAt: 0 }), at)
})

test("a take draws the words heard, the words tidied, or both when they differ", () => {
  assert.deepEqual(textsOf({ text: "Hello there", heard: "hello, there" }), {
    heard: "hello, there",
    tidied: "Hello there",
  })
  assert.deepEqual(textsOf({ text: "Hello there", heard: "Hello there" }), {
    heard: "Hello there",
  })
  assert.deepEqual(textsOf({ text: "Hello there" }), { tidied: "Hello there" })
})

test("a take its cleanup left alone says so rather than drawing nothing", () => {
  assert.deepEqual(textsOf({ text: "Hello there", heard: "Hello there", level: "smart" }), {
    heard: "Hello there",
    unchanged: true,
  })
  assert.deepEqual(textsOf({ text: "Hello there", heard: "Hello there", level: "medium" }), {
    heard: "Hello there",
    unchanged: true,
  })
  assert.deepEqual(
    textsOf({ text: "Hello there", heard: "hello, there", level: "smart" }),
    { heard: "hello, there", tidied: "Hello there" },
    "a cleanup that changed the words draws the words it left",
  )
})

test("what tidied a take names the level alone, never the model that heard it", () => {
  assert.equal(tidiedLine({}), null)
  assert.equal(tidiedLine({ level: "none" }), "None")
  assert.equal(tidiedLine({ level: "light" }), "Light")
  assert.equal(
    tidiedLine({ level: "medium", provider: "groq", model: "whisper-large-v3" }),
    "Medium",
    "the model that heard the take is the transcriber's, named under Transcribed",
  )
  assert.equal(
    tidiedLine({ level: "smart", provider: "Local", model: "Cohere Transcribe 2 Nano" }),
    "Muesli Cleanup 0.8B",
    "the phone's transcription model did not do the cleaning",
  )
  assert.equal(
    tidiedLine({ provider: "local", model: "whisper" }),
    null,
    "nothing tidied it, so there is no line at all",
  )
})

test("who heard a take names the host/model, or just the model for Local", () => {
  assert.equal(transcriberOf({}), null)
  assert.equal(transcriberOf({ provider: "Local", model: "Cohere Transcribe 2 Nano" }), "Cohere Transcribe 2 Nano")
  assert.equal(transcriberOf({ provider: "Local" }), "Local")
  assert.equal(
    transcriberOf({ provider: "groq", model: "whisper-large-v3" }),
    "groq/whisper-large-v3",
  )
  assert.equal(transcriberOf({ provider: "local" }), "local")
})

test("the small words a row and its sheet use", () => {
  assert.equal(wordsLabel(1), "1 word")
  assert.equal(wordsLabel(2), "2 words")
  assert.equal(spokenLabel(500), "0.5s spoken")
  assert.equal(spokenLabel(65_000), "1m 5s spoken")
})
