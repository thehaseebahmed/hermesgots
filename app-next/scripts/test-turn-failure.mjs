// The provider failure's classified words: a known class says a short reason and hint, the raw
// failure text stays underneath, and an unknown class or an older host falls back to the raw text.
import assert from "node:assert/strict"
import test from "node:test"

import { readSessionFailure } from "../src/chat-next/api.ts"
import {
  failureDetailsOf,
  failureMapsOf,
  failureWords,
  TURN_FAILURE_WORDS,
} from "../src/lib/turn-failure.ts"

const NOW = 1_800_000_000_000

test("a known class says a short reason, its hint and keeps the raw text underneath", () => {
  assert.deepEqual(
    failureWords(
      {
        text: "429 from the provider: the usage window is spent.",
        failureClass: "rate_limit",
        retryable: true,
        resetsAt: NOW + 12 * 60_000,
      },
      NOW,
    ),
    {
      line: "Rate limited by the provider — retryable, resets in 12 min",
      detail: "429 from the provider: the usage window is spent.",
    },
  )
})

test("a known class with no hint is the sentence alone", () => {
  assert.deepEqual(
    failureWords({ text: "The stream closed.", failureClass: "server_error" }, NOW),
    {
      line: "The provider had a server error",
      detail: "The stream closed.",
    },
  )
})

test("a non-retryable class says so", () => {
  assert.equal(
    failureWords(
      { text: "Invalid key.", failureClass: "auth_permanent", retryable: false },
      NOW,
    ).line,
    "The provider refused this key — not retryable",
  )
})

test("attempts over one are a hint of their own", () => {
  assert.equal(
    failureWords(
      { text: "Overloaded.", failureClass: "overloaded", retryable: true, attempts: 3 },
      NOW,
    ).line,
    "The provider is overloaded — retryable, after 3 attempts",
  )
  assert.equal(
    failureWords({ text: "Overloaded.", failureClass: "overloaded", attempts: 1 }, NOW).line,
    "The provider is overloaded",
    "one attempt is the ordinary case and says nothing",
  )
})

test("a reset time already past is not a countdown", () => {
  assert.equal(
    failureWords(
      { text: "Limited.", failureClass: "rate_limit", retryable: true, resetsAt: NOW - 1 },
      NOW,
    ).line,
    "Rate limited by the provider — retryable",
  )
  assert.equal(
    failureWords(
      { text: "Limited.", failureClass: "rate_limit", resetsAt: NOW },
      NOW,
    ).line,
    "Rate limited by the provider",
  )
})

test("a reset time is worded in minutes, hours or days", () => {
  const line = (ms) =>
    failureWords({ text: "Limited.", failureClass: "rate_limit", resetsAt: NOW + ms }, NOW).line
  assert.equal(line(30_000), "Rate limited by the provider — resets in under a minute")
  assert.equal(line(12 * 60_000), "Rate limited by the provider — resets in 12 min")
  assert.equal(
    line(59 * 60_000 + 30_000),
    "Rate limited by the provider — resets in 60 min",
    "a reset 30 s short of an hour is not 0h 59m",
  )
  assert.equal(line(2 * 3_600_000 + 5 * 60_000), "Rate limited by the provider — resets in 2h 5m")
  assert.equal(line(2 * 3_600_000), "Rate limited by the provider — resets in 2h")
  assert.equal(
    line(3 * 86_400_000 + 4 * 3_600_000),
    "Rate limited by the provider — resets in 3d 4h",
  )
})

test("a class the app does not know falls back to the raw text, with no guessed hint", () => {
  assert.deepEqual(
    failureWords(
      {
        text: "Provider said something new.",
        failureClass: "a_newer_reason",
        retryable: true,
        resetsAt: NOW + 60_000,
      },
      NOW,
    ),
    { line: "Provider said something new." },
  )
  assert.equal(TURN_FAILURE_WORDS.unknown, undefined, "the classifier's unknown bucket is not translated")
})

test("a failure with no class renders exactly today's text", () => {
  assert.deepEqual(
    failureWords({ text: "The model provider didn't respond." }, NOW),
    { line: "The model provider didn't respond." },
  )
})

test("a classified failure with no words still says its reason", () => {
  assert.deepEqual(
    failureWords({ text: "", failureClass: "billing" }, NOW),
    { line: "This account is out of credit" },
  )
})

test("a failure with neither words nor a class keeps a plain line", () => {
  assert.deepEqual(failureWords({ text: "" }, NOW), { line: "The turn failed." })
})

test("every known class has words and no sentence ends on a full stop", () => {
  for (const [reason, words] of Object.entries(TURN_FAILURE_WORDS)) {
    assert.ok(words.trim().length > 0, `${reason} has words`)
    assert.equal(words.endsWith("."), false, `${reason}'s words join a hint without a full stop`)
  }
})

test("a device record carries the old build's words and this build's details, both ways", () => {
  const details = {
    "1": { text: "You have used up this account's usage for now.", failureClass: "rate_limit" },
    "2": { text: "Invalid key.", failureClass: "auth", retryable: false },
  }
  const maps = failureMapsOf(details)
  assert.deepEqual(maps.failures, {
    "1": "You have used up this account's usage for now.",
    "2": "Invalid key.",
  })
  assert.deepEqual(maps.failureDetails, details, "the typed detail rides beside the old map")
  assert.equal(typeof maps.failures["1"], "string", "an older build reads plain words from `failures`")
  assert.deepEqual(failureDetailsOf(maps.failures, maps.failureDetails), details)

  assert.deepEqual(
    failureDetailsOf({ "1": "Words an older build kept." }, undefined),
    { "1": { text: "Words an older build kept." } },
    "a record from before the typed fields reads as its text",
  )
  assert.equal(failureDetailsOf(undefined, undefined), undefined)
  assert.deepEqual(failureMapsOf(undefined), {})
})

const CONNECTION = { server: "http://hermes.test/v1", key: "k" }

async function answerFailure(body) {
  const was = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify(body), { status: 200 })
  try {
    return await readSessionFailure(CONNECTION, "s")
  } finally {
    globalThis.fetch = was
  }
}

test("the failure route's typed fields are read and its seconds become milliseconds", async () => {
  assert.deepEqual(
    await answerFailure({
      text: "429 from the provider",
      at: 1_800_000_000,
      failure_class: "rate_limit",
      failure_retryable: true,
      failure_resets_at: 1_800_000_720,
      failure_attempts: 3,
    }),
    {
      text: "429 from the provider",
      at: 1_800_000_000_000,
      failureClass: "rate_limit",
      retryable: true,
      resetsAt: 1_800_000_720_000,
      attempts: 3,
    },
  )
})

test("an older host's answer carries the words alone, as before", async () => {
  assert.deepEqual(
    await answerFailure({ text: "You have used up this account's usage for now.", at: 1_800_000_000 }),
    { text: "You have used up this account's usage for now.", at: 1_800_000_000_000 },
  )
})

test("a classified failure with no words still answers with its class", async () => {
  assert.deepEqual(
    await answerFailure({
      text: null,
      at: null,
      failure_class: "auth_permanent",
      failure_retryable: false,
    }),
    { text: "", failureClass: "auth_permanent", retryable: false },
  )
})

test("an answer with neither words nor a class is no failure, and wrong types are dropped", async () => {
  assert.equal(await answerFailure({ text: null, at: null }), undefined)
  assert.deepEqual(
    await answerFailure({
      text: "Something went wrong.",
      failure_class: "",
      failure_retryable: "yes",
      failure_resets_at: -5,
      failure_attempts: 1.5,
      at: "yesterday",
    }),
    { text: "Something went wrong." },
  )
})
