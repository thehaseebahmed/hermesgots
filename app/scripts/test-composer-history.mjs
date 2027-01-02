/**
 * The composer's own take as a History row: the words that landed, the words heard, and what tidied
 * them. The rule this pins is the one that made a cleaned take look uncleaned: a reply that repeats
 * the words it was given is the Smart model having answered, not cleanup having gone missing.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { composerTake } from "../src/lib/dictation-take.ts"

const take = {
  id: "c1",
  at: 1_800_000_000_000,
  profileId: "p1",
  text: "Remind me to call the dentist on Thursday morning.",
  heard: "Remind me to call the dentist on Thursday morning.",
  ms: 4200,
  provider: "Local",
  model: "Cohere Transcribe 2 Nano",
}

test("a take Smart cleanup answered names Smart even when the words did not change", () => {
  assert.deepEqual(composerTake({ ...take, smart: true }), {
    id: "c1",
    at: 1_800_000_000_000,
    profileId: "p1",
    text: "Remind me to call the dentist on Thursday morning.",
    heard: "Remind me to call the dentist on Thursday morning.",
    ms: 4200,
    level: "smart",
    cleaned: false,
    provider: "Local",
    model: "Cohere Transcribe 2 Nano",
  })
})

test("a reply that changed the words carries them as the text and says they moved", () => {
  const row = composerTake({
    ...take,
    smart: true,
    text: "I need you to call the dentist tomorrow and reschedule the cleaning.",
    heard: "um so I need you to uh call the dentist tomorrow and reschedule the cleaning",
  })
  assert.equal(row.text, "I need you to call the dentist tomorrow and reschedule the cleaning.")
  assert.equal(row.heard, "um so I need you to uh call the dentist tomorrow and reschedule the cleaning")
  assert.equal(row.level, "smart")
  assert.equal(row.cleaned, true)
})

test("a take Smart cleanup never ran on claims no level", () => {
  const row = composerTake({ ...take, smart: false })
  assert.equal(row.level, undefined)
  assert.equal(row.cleaned, undefined)
  assert.equal(row.heard, take.heard, "the words as heard are still the row's own")
})

test("a take a host tidied keeps the host's level and whether it changed the words", () => {
  const row = composerTake({
    id: "c2",
    at: 1_800_000_000_000,
    profileId: "p1",
    text: "Move the meeting to Friday.",
    heard: "",
    ms: 3100,
    level: "medium",
    cleaned: true,
  })
  assert.equal(row.level, "medium")
  assert.equal(row.cleaned, true)
  assert.equal("heard" in row, false, "a host answers no words heard, so the row carries none")
})

test("a take a host heard carries the words as heard beside the ones it landed", () => {
  const row = composerTake({
    id: "c3",
    at: 1_800_000_000_000,
    profileId: "p1",
    text: "Move the meeting to Friday.",
    heard: "um move the meeting to Friday",
    ms: 5400,
    level: "medium",
    cleaned: true,
    provider: "groq",
    model: "whisper-large-v3",
  })
  assert.deepEqual(row, {
    id: "c3",
    at: 1_800_000_000_000,
    profileId: "p1",
    text: "Move the meeting to Friday.",
    heard: "um move the meeting to Friday",
    ms: 5400,
    level: "medium",
    cleaned: true,
    provider: "groq",
    model: "whisper-large-v3",
  })
})

test("a take that heard nothing is no row at all", () => {
  assert.equal(composerTake({ ...take, text: "   " }), null)
})

test("a row keeps the phone's own clock and whole milliseconds", () => {
  const row = composerTake({ ...take, text: "  Hello there  ", ms: 1199.6 })
  assert.equal(row.text, "Hello there")
  assert.equal(row.ms, 1200)
  assert.equal(row.at, take.at)
})
