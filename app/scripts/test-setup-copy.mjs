/**
 * The words of the first run, one entry per state (ADR 0197): every state has one, no step borrows
 * another's words, and a card belongs to the four steps that state a consequence a reader could not
 * guess rather than to every step.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { SETUP_COPY } from "../src/lib/setup-copy.ts"

const STATES = [
  "sign-in",
  "turn-on",
  "unlock",
  "sync-error",
  "recovery-code",
  "leaderboard",
  "link",
]

/** The steps whose consequence is worth a card. The rest say their one fact under the headline. */
const WITH_CARD = ["turn-on", "sync-error", "recovery-code", "leaderboard"]

/**
 * One entry's fields, by the name a failure should say: always the headline and its support line, and
 * the card's own only where the step has one.
 */
function fieldsOf(state) {
  const copy = SETUP_COPY[state]
  assert.ok(copy, `${state} has an entry`)
  const fields = { title: copy.title, support: copy.support }
  if (copy.card) {
    fields.eyebrow = copy.card.eyebrow
    fields["card title"] = copy.card.title
    if (copy.card.body) fields["card body"] = copy.card.body
  }
  return fields
}

/** What a comparison reads: the same words in another case or spacing are the same words. */
const read = (text) => text.trim().replace(/\s+/g, " ").toLowerCase()

test("the table holds every state of setup, and no state it never reaches", () => {
  assert.deepEqual(Object.keys(SETUP_COPY).sort(), [...STATES].sort())
})

test("a card belongs to the steps that state a consequence, and to no others", () => {
  const withCard = STATES.filter((state) => SETUP_COPY[state].card)
  assert.deepEqual(withCard.sort(), [...WITH_CARD].sort())
})

for (const state of STATES) {
  test(`${state} says its own words in every field it has, and none of them twice`, () => {
    const fields = fieldsOf(state)
    const names = Object.keys(fields)
    for (const name of names) {
      assert.ok(fields[name].trim(), `${state}'s ${name} has words`)
    }
    const said = names.map((name) => read(fields[name]))
    assert.equal(
      new Set(said).size,
      names.length,
      `${state} does not spend two of its fields on one sentence`,
    )
  })
}

test("no two steps share a headline, so a step is never announced as the one before it", () => {
  const titles = STATES.map((state) => read(SETUP_COPY[state].title))
  assert.equal(new Set(titles).size, STATES.length, "every step's headline is its own")
})

test("no two cards share an eyebrow, so a card's frame says what this step is about", () => {
  const eyebrows = WITH_CARD.map((state) => read(SETUP_COPY[state].card.eyebrow))
  assert.equal(new Set(eyebrows).size, WITH_CARD.length, "every card's eyebrow is its own")
})

test("no step repeats its own headline inside its card", () => {
  for (const state of WITH_CARD) {
    const copy = SETUP_COPY[state]
    assert.notEqual(
      read(copy.card.title),
      read(copy.title),
      `${state}'s card states a consequence rather than the headline again`,
    )
  }
})

test("the recovery-code step says the code is the way back, which is why it is saved", () => {
  const copy = SETUP_COPY["recovery-code"]
  const said = read([copy.title, copy.support, copy.card.eyebrow, copy.card.title].join(" "))
  assert.match(said, /code/, "it names the code")
  assert.match(said, /way back|only way/, "and says it is the way back")
})
