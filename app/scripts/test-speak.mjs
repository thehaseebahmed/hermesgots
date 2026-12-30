/**
 * A reply block's copy and read-aloud rules: the words a press acts on, whether a block carries
 * prose to act on, and how a host's refusal code becomes the app's own sentence.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  blockWords,
  carriesProse,
  REFUSED,
  refusalOf,
  replyWords,
  spokenPieces,
} from "../src/lib/speak.ts"

test("a block's words lose only the space around them", () => {
  assert.equal(
    blockWords("  **Bold** and a list\n- one\n- two  "),
    "**Bold** and a list\n- one\n- two",
  )
  assert.equal(blockWords("   "), "")
})

test("a message's words are its blocks joined, with the files it named taken out", () => {
  assert.equal(replyWords(["First.", "Second."]), "First.\n\nSecond.")
  assert.equal(
    replyWords(["Here they are:\n\nMEDIA:/opt/data/files/chart.png", "And the report."]),
    "Here they are:\n\nAnd the report.",
  )
  assert.equal(replyWords(["MEDIA:/opt/data/files/a.png"]), "")
})

test("a block with prose carries actions and a fence-only block does not", () => {
  assert.equal(carriesProse("Here is the command:\n\n```sh\necho hi\n```"), true)
  assert.equal(carriesProse("```sh\necho hi\n```"), false)
  assert.equal(carriesProse("~~~\ncode\n~~~"), false)
  assert.equal(carriesProse(""), false)
  assert.equal(carriesProse("   \n\t"), false)
  assert.equal(carriesProse("After the fence:\n```\nx\n```"), true)
})

test("every host refusal word maps to the app's own sentence", () => {
  assert.equal(REFUSED.no_voice, "This bot’s host has no voice set up yet.")
  assert.equal(REFUSED.nothing_to_say, "There’s nothing here to read aloud.")
  assert.equal(REFUSED.too_much, "This block is longer than one press reads aloud.")
  assert.equal(REFUSED.bad_text, "This block couldn’t be read aloud.")
  assert.equal(REFUSED.host, "This bot’s host couldn’t read that aloud.")
  assert.equal(REFUSED.away, "Couldn’t reach this bot’s host.")
  assert.equal(REFUSED.slow, "This bot’s host took too long to read that aloud.")
  assert.equal(REFUSED.blocked, "This device wouldn’t play the sound.")
  assert.equal(REFUSED.sound, "The sound the host sent couldn’t play.")
})

test("a refusal reads the host's code out of its error body", () => {
  for (const code of ["no_voice", "nothing_to_say", "too_much", "bad_text"]) {
    const error = { status: 503, body: { error: { message: "host words", code } } }
    assert.equal(refusalOf(error), code, `${code} keeps its own sentence`)
  }
  assert.equal(
    refusalOf({ status: 500, body: { error: { message: "host words", code: "turn_failed" } } }),
    "host",
  )
  assert.equal(refusalOf({ status: 500, body: { error: { message: "no code" } } }), "host")
  assert.equal(
    refusalOf({ status: 500, body: { error: { message: "prototype key", code: "toString" } } }),
    "host",
  )
})

test("a press that never landed, timed out or was blocked is told apart from a refusal", () => {
  assert.equal(refusalOf(new TypeError("Failed to fetch")), "away")
  assert.equal(refusalOf(null), "away")
  assert.equal(refusalOf({ name: "TimeoutError" }), "slow")
  assert.equal(refusalOf({ name: "NotAllowedError" }), "blocked")
  assert.equal(refusalOf({ name: "NotSupportedError", status: 200 }), "blocked")
})

test("a short block is one piece and a long one splits where a reader would pause", () => {
  assert.deepEqual(spokenPieces("Hello there."), ["Hello there."])
  const a = "a".repeat(2500)
  const b = "b".repeat(2500)
  assert.deepEqual(spokenPieces(`${a} x. y\n\n${b}`), [`${a} x. y`, b], "at a paragraph")
  assert.deepEqual(spokenPieces(`${a} x. y ${b}`), [`${a} x.`, `y ${b}`], "else at a sentence")
  assert.deepEqual(spokenPieces(`${a} ${b}`), [a, b], "else between words")
})

test("a piece never passes the 4,000 characters a host counts, nor splits one of them", () => {
  assert.deepEqual(spokenPieces("a".repeat(4000)), ["a".repeat(4000)])
  assert.deepEqual(spokenPieces("a".repeat(4001)), ["a".repeat(4000), "a"])
  assert.deepEqual(spokenPieces("🙂".repeat(4001)), ["🙂".repeat(4000), "🙂"])
})
