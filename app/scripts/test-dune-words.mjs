/** The Dune transcript's word rule: which words arrive flying out of the mound, and how a clear wipes them. */
import assert from "node:assert/strict"
import test from "node:test"

import { emptyWords, reconcileWords } from "../src/lib/dune-words.ts"

test("words already in the box at mount stand still, and every word after it arrives flying", () => {
  const state = emptyWords()
  reconcileWords(state, "Pack the")
  assert.deepEqual(
    state.items.map((it) => it.fly),
    [false, false],
    "the words already there when the panel mounts do not fly",
  )
  state.mounted = true
  reconcileWords(state, "Pack the tent")
  const fresh = state.items.at(-1)
  assert.equal(fresh?.text, "tent")
  assert.equal(fresh?.fly, true, "a word heard after mount flies into the transcript")
  assert.equal(fresh?.order, 0)
})

test("a whole local chunk arrives flying, from its first word to its last", () => {
  const state = emptyWords()
  reconcileWords(state, "Pack the")
  state.mounted = true
  const chunk = ["tent", "and", "the", "blue", "kettle", "tonight", "tomorrow", "we", "climb"]
  reconcileWords(state, ["Pack", "the", ...chunk].join(" "))
  const fresh = state.items.slice(2)
  assert.deepEqual(
    fresh.map((it) => it.text),
    chunk,
  )
  assert.deepEqual(
    fresh.map((it) => it.fly),
    chunk.map(() => true),
    "a local piece can return many words at once; none of the start is skipped",
  )
  assert.deepEqual(
    fresh.map((it) => it.order),
    chunk.map((_, i) => i),
  )
})

test("clearing the transcript leaves the old words to wipe, and the next word flies fresh", () => {
  const state = emptyWords()
  state.mounted = true
  reconcileWords(state, "Pack the tent")
  const before = state.items.map((it) => it.id)
  reconcileWords(state, "")
  assert.equal(state.items.length, 0)
  assert.deepEqual(
    state.leaving?.map((it) => it.id),
    before,
    "the old words are handed to the wipe",
  )
  reconcileWords(state, "Pack")
  assert.equal(state.leaving, null)
  assert.equal(state.items[0].text, "Pack")
  assert.notEqual(state.items[0].id, before[0], "a word said after the clear is a new item")
  assert.equal(state.items[0].fly, true)
})

test("a word the feed rewrites keeps its place, so a drawn word does not fly again", () => {
  const state = emptyWords()
  state.mounted = true
  // A live provider streams the words it is hearing, then commits them: the day comes back recased.
  reconcileWords(state, "Let's move the meeting to friday at ten")
  const heard = state.items.map((it) => it.id)
  assert.deepEqual(
    state.items.map((it) => it.fly),
    heard.map(() => true),
    "every word heard after mount flies",
  )
  reconcileWords(state, "Let's move the meeting to Friday at ten")
  assert.deepEqual(
    state.items.map((it) => it.id),
    heard,
    "no word is a new word just because the feed rewrote it",
  )
  assert.equal(state.items[5].text, "Friday", "the rewritten word shows the feed's own text")
  assert.deepEqual(
    state.items.map((it) => it.fly),
    heard.map(() => true),
    "a word that already flew is still the same word",
  )
  assert.deepEqual(
    state.items.map((it) => it.settle),
    heard.map(() => false),
    "a rewritten word also stays drawn, rather than settling again",
  )
  reconcileWords(state, "Let's move the meeting to Friday at ten sharp")
  const fresh = state.items.at(-1)
  assert.equal(fresh?.text, "sharp")
  assert.equal(fresh?.fly, true, "a word heard after the rewrite flies")
  assert.equal(fresh?.order, 0)
})

test("a place that already held a word does not fly the word that lands there", () => {
  // The provider can take words back while it re-decodes. The place keeps its id, and the engine
  // has already flown that id, so the word that lands there sharpens in place rather than flying.
  const state = emptyWords()
  state.mounted = true
  reconcileWords(state, "Pack the tent and the blue")
  const ids = state.items.map((it) => it.id)
  reconcileWords(state, "Pack the tent and")
  reconcileWords(state, "Pack the tent and blue")
  assert.deepEqual(
    state.items.map((it) => it.id),
    ids.slice(0, 5),
    "the place keeps the id the engine already flew",
  )
  assert.equal(state.items[4].text, "blue")
  assert.equal(state.items[4].fly, false, "it is not flown out of the mound a second time")
  assert.equal(state.items[4].settle, true, "it sharpens where the retracted word stood")
})

test("reconciling the caller's copy leaves the rendered state's places alone", () => {
  // The component hands the rule a shallow copy, so the places array is shared with the state that
  // is already rendered. A write into it would grow the rendered transcript's place list.
  const state = emptyWords()
  state.mounted = true
  reconcileWords(state, "Pack the tent")
  const next = { ...state }
  reconcileWords(next, "Pack the tent and the blue")
  assert.equal(state.slots.length, 3, "the state that was already drawn keeps its own places")
  assert.equal(next.slots.length, 6, "the copy carries the new places")
  assert.deepEqual(next.slots.slice(0, 3), state.slots, "and keeps the ids already in place")
})

test("a word that lands on a place the feed emptied settles, even when the words differ", () => {
  const state = emptyWords()
  state.mounted = true
  reconcileWords(state, "Pack the tent and the blue")
  reconcileWords(state, "Pack the tent and")
  reconcileWords(state, "Pack the tent and blue")
  assert.deepEqual(
    state.items.map((it) => [it.text, it.fly, it.settle]),
    [
      ["Pack", true, false],
      ["the", true, false],
      ["tent", true, false],
      ["and", true, false],
      ["blue", false, true],
    ],
    "the word lands on the emptied place instead of flying out of the mound",
  )
  // More speech arrives at the place the retracted word held: it settles there for the same reason,
  // and the place after it is a fresh one, so that word flies.
  reconcileWords(state, "Pack the tent and blue tonight tomorrow")
  assert.deepEqual(
    state.items.map((it) => [it.text, it.fly, it.settle]),
    [
      ["Pack", true, false],
      ["the", true, false],
      ["tent", true, false],
      ["and", true, false],
      ["blue", false, false],
      ["tonight", false, true],
      ["tomorrow", true, false],
    ],
    "a place that was emptied settles once, and a place that never held a word flies",
  )
})

