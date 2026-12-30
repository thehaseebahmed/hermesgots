/**
 * The kept formatters answer what `toLocaleDateString`, `toLocaleTimeString` and `toLocaleString`
 * answer for the same arguments, defaults included: the lint sends every date and number the app
 * draws through them (`src/lib/format.ts`), so a difference here would be a changed word on screen.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { dateWords, momentWords, numberWords, timeWords } from "../src/lib/format.ts"

const moments = [
  Date.UTC(2026, 11, 22, 19, 5, 9),
  Date.UTC(2025, 0, 1, 0, 0, 0),
  Date.UTC(2026, 6, 4, 12, 30, 45),
  // Dates the calls can't read, which they answer as `Invalid Date`.
  NaN,
  Infinity,
  8.64e15 + 1,
]
const locales = [undefined, "en", "en-US", "en-GB", "nl-NL", "ar-EG"]
const options = [
  undefined,
  {},
  { weekday: "long" },
  { weekday: "short" },
  { day: "numeric", month: "short" },
  { day: "numeric", month: "long" },
  { month: "short", year: "numeric" },
  { month: "long", day: "numeric", year: "numeric" },
  { weekday: "long", day: "numeric", month: "long" },
  { hour: "numeric", minute: "2-digit" },
  { hour: "2-digit", minute: "2-digit" },
  { dateStyle: "medium" },
  { timeStyle: "short" },
  { dateStyle: "short", timeStyle: "short" },
  { timeZone: "UTC" },
  { hour12: false },
]

/** What a call answers, or the kind of error it throws: both are what a caller sees. */
function outcome(call) {
  try {
    return call()
  } catch (error) {
    return `throws ${error.constructor.name}`
  }
}

test("each kept formatter answers what the call it replaces answers", () => {
  for (const at of moments)
    for (const locale of locales)
      for (const given of options) {
        const date = new Date(at)
        const said = JSON.stringify({ at, locale, given })
        assert.equal(
          outcome(() => dateWords(at, locale, given)),
          outcome(() => date.toLocaleDateString(locale, given)),
          `date ${said}`,
        )
        assert.equal(
          outcome(() => timeWords(date, locale, given)),
          outcome(() => date.toLocaleTimeString(locale, given)),
          `time ${said}`,
        )
        assert.equal(
          outcome(() => momentWords(at, locale, given)),
          outcome(() => date.toLocaleString(locale, given)),
          `moment ${said}`,
        )
      }
})

test("a number reads as toLocaleString reads it", () => {
  for (const count of [0, 1, 12, 1234, 1234567.891, -42, NaN])
    for (const locale of locales)
      for (const given of [undefined, {}, { maximumFractionDigits: 0 }, { style: "percent" }])
        assert.equal(
          outcome(() => numberWords(count, locale, given)),
          outcome(() => count.toLocaleString(locale, given)),
        )
})

// `""` isn't in the comparisons above: V8 refuses it until a call without a locale has run, and
// answers in the default from then on. The kept formatters refuse it every time, as the spec does.
test("an empty locale is refused, after a call without one too", () => {
  const at = Date.UTC(2026, 11, 22)
  dateWords(at)
  numberWords(12)
  assert.throws(() => dateWords(at, ""), RangeError)
  assert.throws(() => timeWords(at, ""), RangeError)
  assert.throws(() => momentWords(at, ""), RangeError)
  assert.throws(() => numberWords(12, ""), RangeError)
})

test("a formatter is made once for the same arguments", () => {
  const made = Intl.DateTimeFormat
  let count = 0
  Intl.DateTimeFormat = function (...args) {
    count += 1
    return new made(...args)
  }
  try {
    const at = Date.UTC(2031, 2, 3)
    for (let i = 0; i < 50; i += 1) dateWords(at + i, "en-150", { day: "numeric" })
    assert.equal(count, 1, "fifty dates in one style made one formatter")
  } finally {
    Intl.DateTimeFormat = made
  }
})
