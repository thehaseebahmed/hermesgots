/**
 * A canvas build's check report, read off the words the host posts it in: a report is told from a
 * message the reader wrote by its opening and closing lines, and its card draws the tests, the
 * console and the screenshots the words list.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  CHECK_CLOSING,
  CHECK_CONSOLE,
  CHECK_NO_TESTS,
  CHECK_OPENING,
  CHECK_SHOTS,
  CHECK_TESTS,
  checkReportOf,
  checkVerdict,
} from "../src/lib/check-report.ts"

const REPORT = [
  CHECK_OPENING,
  "",
  CHECK_TESTS,
  "- the heading is split: passed",
  "- the total: rounds: failed — expected 12.50, got 12.5",
  "",
  CHECK_CONSOLE,
  "- error: TypeError: total is undefined",
  "- warn: the font fell back",
  "",
  "The screenshots are attached: 390px and 768px, in light and dark.",
  CHECK_SHOTS,
  "- 390px, light: /h/canvas/c1/checks/390-light.png",
  "- 390px, dark: /h/canvas/c1/checks/390-dark.png",
  "- 768px, light: /h/canvas/c1/checks/768-light.png",
  "- 768px, dark: /h/canvas/c1/checks/768-dark.png",
  "",
  CHECK_CLOSING,
].join("\n")

test("a report reads into its tests, its console and its screenshots", () => {
  assert.deepEqual(checkReportOf(REPORT), {
    tests: [
      { name: "the heading is split", ok: true, error: null },
      { name: "the total: rounds", ok: false, error: "expected 12.50, got 12.5" },
    ],
    console: ["error: TypeError: total is undefined", "warn: the font fell back"],
    shots: [
      { path: "/h/canvas/c1/checks/390-light.png", label: "390 · light" },
      { path: "/h/canvas/c1/checks/390-dark.png", label: "390 · dark" },
      { path: "/h/canvas/c1/checks/768-light.png", label: "768 · light" },
      { path: "/h/canvas/c1/checks/768-dark.png", label: "768 · dark" },
    ],
  })
})

test("a report a released host wrote, its images inline and no paths beside them, still reads", () => {
  const older = [
    CHECK_OPENING,
    "",
    CHECK_NO_TESTS,
    "",
    "The four screenshots are attached: 390px and 768px, in light and dark.",
    "[screenshot]",
    "",
    CHECK_CLOSING,
  ].join("\n")
  assert.deepEqual(checkReportOf(older), { tests: [], console: [], shots: [] })
})

test("a released host's heading for the paths still reads them", () => {
  const paths = [
    CHECK_OPENING,
    "",
    CHECK_NO_TESTS,
    "",
    "The four screenshots are at:",
    "- 390px, light: /a.png",
    "",
    CHECK_CLOSING,
  ].join("\n")
  assert.deepEqual(checkReportOf(paths)?.shots, [{ path: "/a.png", label: "390 · light" }])
})

test("a message the reader wrote is no report, even one opening on the report's own words", () => {
  assert.equal(checkReportOf("Make the heading bigger"), undefined)
  assert.equal(checkReportOf(`Why did you say "${CHECK_OPENING}"?`), undefined)
  assert.equal(checkReportOf(`${CHECK_OPENING} What does this mean?`), undefined)
  assert.equal(checkReportOf(`${CHECK_OPENING}\n\nWhat does this mean?`), undefined)
  // The closing line alone is not enough either: a report says how its tests went.
  assert.equal(checkReportOf(`${CHECK_OPENING}\n\n${CHECK_CLOSING}`), undefined)
})

test("a report's verdict is the check flag's own rule: a failed test fails it, a console error is counted beside it", () => {
  const pass = { name: "a", ok: true, error: null }
  const fail = { name: "b", ok: false, error: "no" }
  const verdict = (tests, console = []) => checkVerdict({ tests, console, shots: [] })
  assert.deepEqual(verdict([pass, pass]), {
    words: "All 2 checks passed",
    failed: false,
    errors: 0,
  })
  assert.deepEqual(verdict([pass]), { words: "The check passed", failed: false, errors: 0 })
  assert.deepEqual(verdict([pass, fail, fail]), {
    words: "1 of 3 checks passed",
    failed: true,
    errors: 0,
  })
  // The publisher flags these passing (its tests all passed, or there were none), so the card must too.
  assert.deepEqual(verdict([pass], ["error: TypeError"]), {
    words: "The check passed · 1 console error",
    failed: false,
    errors: 1,
  })
  assert.deepEqual(verdict([], ["error: a", "error: b"]), {
    words: "No tests filed · 2 console errors",
    failed: false,
    errors: 2,
  })
  assert.deepEqual(verdict([pass], ["warn: the font fell back"]), {
    words: "The check passed",
    failed: false,
    errors: 0,
  })
  assert.deepEqual(verdict([]), { words: "No tests filed", failed: false, errors: 0 })
})
