// The / and @ word at the end of a message, which opens the composer's menu.
import assert from "node:assert/strict"
import test from "node:test"

import { pickMarks, pickToken, ranked, withPick } from "../src/chat-next/pick-token.ts"

test("a sign that begins a word opens the menu, with what's typed after it", () => {
  assert.deepEqual(pickToken("/"), { sign: "/", query: "", start: 0, end: 1 })
  assert.deepEqual(pickToken("ask @Ar"), { sign: "@", query: "Ar", start: 4, end: 7 })
  assert.equal(pickToken("and/or"), null)
  assert.equal(pickToken("see https://x.dev/a"), null)
  assert.equal(pickToken("mail me@home"), null)
  assert.equal(pickToken("/plan "), null, "a space after it closes the menu")
})

test("a pick takes the token's place", () => {
  const token = pickToken("please /pl")
  assert.deepEqual(withPick("please /pl", token, "plan"), { words: "please /plan ", caret: 13 })
})

test("the word is read at the caret, so a skill earlier in the message opens the menu", () => {
  const words = "/review then tell me"
  assert.deepEqual(pickToken(words, 7), { sign: "/", query: "review", start: 0, end: 7 })
  assert.deepEqual(pickToken(words, 3), { sign: "/", query: "re", start: 0, end: 7 })
  assert.equal(pickToken(words, 8), null, "past the space, no menu")
  assert.equal(pickToken(words), null, "the end of the words is the default caret")
})

test("a pick mid-message replaces the whole word and adds no second space", () => {
  const words = "/review then tell me"
  assert.deepEqual(withPick(words, pickToken(words, 3), "plan"), {
    words: "/plan then tell me",
    caret: 6,
  })
})

test("names that start with the query come first", () => {
  const items = [
    { name: "deploy" },
    { name: "plan" },
    { name: "explain", sub: "says what code does" },
  ]
  assert.deepEqual(
    ranked(items, "pl").map((item) => item.name),
    ["plan", "deploy", "explain"],
  )
})

test("matched skills and @ references are marked in the typed text", () => {
  const marks = pickMarks(
    "run /Plan, then ask @Scout and @My thread about /usr/bin/plan and and/or",
    ["plan"],
    ["Scout", "My thread"],
  )
  assert.deepEqual(
    marks.map((mark) => [mark.kind, mark.start, mark.end]),
    [
      ["skill", 4, 9],
      ["mention", 20, 26],
      ["mention", 31, 41],
    ],
  )
  assert.equal(marks.some((mark) => mark.start === 0), false, "no leading-space-only match")
})

test("a name only matches whole, at a word boundary", () => {
  assert.deepEqual(pickMarks("/planning please", ["plan"]), [], "a longer word stays plain")
  assert.deepEqual(pickMarks("mail me@home", ["home"], ["home"]), [], "an email stays plain")
  assert.deepEqual(pickMarks("/plan\nnext", ["plan"]).map((m) => [m.start, m.end]), [[0, 5]])
  assert.deepEqual(pickMarks("@ScoutX", [], ["Scout"]), [], "a longer name stays plain")
  assert.deepEqual(pickMarks("", ["plan"], ["Scout"]), [])
})
