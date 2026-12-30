/** Developer's Dictation test: what counts as the same words, who a test puts first and when it won't say, and what is left to run. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  AS_HEARD,
  cleanScores,
  EMPTY_TEST,
  hardestFirst,
  hearScores,
  markReply,
  needsFix,
  outcome,
  percentWords,
  pickedModels,
  sameWords,
  samplesFor,
  secondsWords,
  stepsLeft,
  stepsOf,
  suggester,
  toldApart,
  wordEdits,
} from "../src/lib/dictation-test.ts"
import { BUILT_IN_SAMPLES, SAMPLE_SETS } from "../src/lib/dictation-test-samples.ts"

const reply = (text, ms = 500) => ({ text, ms })

const testOf = (over = {}) => ({
  id: "t",
  createdAt: 1,
  state: "finished",
  cleaners: ["muesli", "coot"],
  hearers: [],
  samples: [],
  cleaned: {},
  heard: {},
  broken: {},
  ...over,
})

test("case, punctuation, how a number is written and small filler words don't count", () => {
  assert.ok(sameWords("send it at five thirty five", "Send it at 5 35."))
  assert.ok(sameWords("So, the third of May.", "the 3rd of May"))
  assert.ok(sameWords("twenty five chairs", "25 chairs"))
  assert.ok(sameWords("two hundred and six rows", "206 rows"))
  assert.ok(sameWords("um it’s fine", "It's fine."))
})

test("a changed, dropped or added word does count", () => {
  assert.ok(!sameWords("send it to Maya", "send it to Tom"))
  assert.ok(!sameWords("do not send it", "do send it"))
  assert.ok(!sameWords("nine chairs", "ninety chairs"))
  assert.equal(wordEdits(["a", "b", "c"], ["a", "x", "c", "d"]), 2)
  assert.equal(wordEdits([], ["a"]), 1)
})

test("a reply is marked where it differs from the answer", () => {
  assert.deepEqual(markReply("Send it to Maya now.", "Send it to Tom."), [
    { text: "Send it to", kind: "same" },
    { text: "Maya now.", kind: "extra" },
    { text: "Tom.", kind: "missing" },
  ])
  assert.deepEqual(markReply("send IT", "Send it."), [{ text: "send IT", kind: "same" }])
})

const FIX = { id: "fix", heard: "to Maya no wait Tom", wanted: "To Tom." }
const FINE = { id: "fine", heard: "call the bank", wanted: "Call the bank." }

test("fixed and left alone are counted apart, beside the words as heard", () => {
  const run = testOf({
    samples: [FIX, FINE],
    cleaned: {
      muesli: { fix: reply("To Tom.", 400), fine: reply("Call the bank.", 600) },
      coot: { fix: reply("To Tom.", 300), fine: reply("Call a bank.", 300) },
    },
  })
  assert.ok(needsFix(FIX) && !needsFix(FINE))
  const scores = cleanScores(run)
  assert.equal(scores[0].id, "muesli")
  assert.deepEqual(
    scores.map(({ id, right, fixed, kept }) => [id, right, fixed, kept]).sort(),
    [
      [AS_HEARD, 1, 0, 1],
      ["coot", 1, 1, 0],
      ["muesli", 2, 1, 1],
    ].sort(),
  )
  assert.equal(scores[0].ms, 500, "the middle of its times")
  assert.equal(scores.find((one) => one.id === AS_HEARD).ms, undefined)
  assert.equal(outcome(run, "coot", FINE), false)
})

test("level on samples, the more words right leads, then the quicker one", () => {
  const same = { fix: reply("To Tom.", 900) }
  const run = testOf({
    samples: [FIX],
    cleaned: { muesli: same, coot: { fix: reply("To Tom", 200) } },
  })
  assert.equal(cleanScores(run)[0].id, "coot")
})

test("a model that couldn't run is out of the standings and out of what is left", () => {
  const run = testOf({ samples: [FIX], broken: { muesli: "No room." } })
  assert.deepEqual(
    stepsLeft(run).map((one) => one.model),
    ["coot"],
  )
  assert.deepEqual(
    cleanScores(run).map((one) => one.id),
    [AS_HEARD],
  )
})

/** `a` samples only Muesli got right, `b` only Coot, `both` both. */
const split = (a, b, both) => {
  const samples = Array.from({ length: a + b + both }, (_, i) => ({ ...FINE, id: `${i}` }))
  const said = (right) => reply(right ? "call the bank" : "call")
  return testOf({
    samples,
    cleaned: {
      muesli: Object.fromEntries(samples.map((one, i) => [one.id, said(i < a || i >= a + b)])),
      coot: Object.fromEntries(samples.map((one, i) => [one.id, said(i >= a)])),
    },
  })
}

test("two models are told apart only when a coin wouldn't split them so", () => {
  assert.ok(!toldApart(split(0, 0, 30), "muesli", "coot"), "never on a dead heat")
  assert.ok(!toldApart(split(5, 0, 30), "muesli", "coot"), "5 to 0 is p = 0.063")
  assert.ok(toldApart(split(6, 0, 30), "muesli", "coot"), "6 to 0 is p = 0.031")
  assert.ok(!toldApart(split(8, 2, 0), "muesli", "coot"), "8 to 2 is p = 0.109")
  assert.ok(toldApart(split(9, 1, 0), "coot", "muesli"), "9 to 1 is p = 0.021, whoever leads")
})

test("a transcription model is scored on the recordings, against the words said", () => {
  const said = { ...FIX, said: "to Maya, no wait, Tom" }
  const run = testOf({
    hearers: ["full", "lite"],
    samples: [said, FINE],
    heard: {
      full: { fix: reply("to Maya no wait Tom", 900) },
      lite: { fix: reply("to my no wait Tom", 300) },
    },
  })
  assert.equal(
    stepsOf(run).filter((one) => one.kind === "hear").length,
    2,
    "typed samples have no sound",
  )
  const [first, second] = hearScores(run)
  assert.deepEqual([first.id, first.accuracy], ["full", 1])
  assert.deepEqual([second.id, second.accuracy], ["lite", 0.8])
})

test("the test runs a model at a time and knows what it has run", () => {
  const run = testOf({ samples: [FIX, FINE], cleaned: { muesli: { fix: reply("x") } } })
  assert.deepEqual(
    stepsLeft(run).map((one) => `${one.model} ${one.sample.id}`),
    ["muesli fine", "coot fix", "coot fine"],
  )
})

test("the samples most models missed come first", () => {
  const run = testOf({
    samples: [FINE, FIX],
    cleaned: {
      muesli: { fine: reply("call the bank"), fix: reply("no") },
      coot: { fine: reply("call the bank"), fix: reply("no") },
    },
  })
  assert.deepEqual(
    hardestFirst(run).map((one) => one.id),
    ["fix", "fine"],
  )
})

test("every model on the device takes part until it is switched off", () => {
  const state = {
    recommended: "full",
    models: [
      { id: "full", phase: "missing" },
      { id: "lite", phase: "ready" },
      { id: "smart", phase: "ready" },
    ],
    engines: [
      { id: "muesli", phase: "ready" },
      { id: "coot", phase: "ready" },
      { id: "emberon", phase: "downloading" },
    ],
  }
  assert.deepEqual(pickedModels(EMPTY_TEST, state), {
    cleaners: ["muesli", "coot"],
    hearers: ["lite"],
  })
  assert.deepEqual(pickedModels({ ...EMPTY_TEST, off: ["coot", "lite"] }, state), {
    cleaners: ["muesli"],
    hearers: [],
  })
  assert.deepEqual(pickedModels(EMPTY_TEST, undefined), { cleaners: [], hearers: [] })
})

test("a test holds a sample's words, never who said them", () => {
  const own = { ...FIX, createdAt: 1, country: "Pakistan", language: "Urdu" }
  assert.deepEqual(samplesFor("own", [FINE], [own]), [FIX])
  assert.equal(samplesFor("both", [FINE], [own]).length, 2)
  assert.deepEqual(samplesFor("built-in", [FINE], [own]), [FINE])
})

test("each model writes a first answer in turn", () => {
  assert.deepEqual(
    [0, 1, 2].map((made) => suggester(["muesli", "coot"], made)),
    ["muesli", "coot", "muesli"],
  )
  assert.equal(suggester([], 3), undefined)
})

test("a share is never rounded up to all of it", () => {
  assert.equal(percentWords(0.999), "99%")
  assert.equal(percentWords(1), "100%")
  assert.equal(secondsWords(540), "0.5 s")
  assert.equal(secondsWords(12_400), "12 s")
})

test("half the built-in samples need a fix, and each is credited to a set", () => {
  assert.equal(new Set(BUILT_IN_SAMPLES.map((one) => one.id)).size, BUILT_IN_SAMPLES.length)
  assert.equal(BUILT_IN_SAMPLES.filter(needsFix).length * 2, BUILT_IN_SAMPLES.length)
  for (const one of BUILT_IN_SAMPLES) assert.ok(SAMPLE_SETS[one.set], `${one.id} names its set`)
})
