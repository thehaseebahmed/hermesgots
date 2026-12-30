/**
 * A list of words, joined as the app says one: the three `Intl.ListFormat` copies that had grown in a
 * session row, the Code route and the Edit sheet are one `joinWords` now, and this pins the two- and
 * three-item forms it answers.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { joinWords } from "../src/lib/format.ts"

// `joinWords` reads the device's locale, as the app does, so the worked examples below are the
// English ones. A machine that runs in another locale says a list its own way — that is the app's
// promise rather than a failure here — so the case is skipped there and says so.
const locale = new Intl.ListFormat().resolvedOptions().locale
const englishUS = locale === "en-US"

test(
  "two and three words are joined as a sentence joins them",
  { skip: englishUS ? false : `this device speaks ${locale}` },
  () => {
    assert.equal(joinWords(["maze", "engine"]), "maze and engine", "two words take and")
    assert.equal(
      joinWords(["maze", "engine", "notes"]),
      "maze, engine, and notes",
      "three take a comma each and a final and",
    )
  },
)
