// A session's mode as the app reads it: an absent one takes the default, Auto; one the app cannot
// read never grants what Auto does. The sheet shows Accept edits in Auto's place on a bot that
// cannot answer for it, so the two readers stay one rule.
import assert from "node:assert/strict"
import test from "node:test"

import { DEFAULT_MODE, MODES, sessionMode, shownMode } from "../src/lib/db.ts"

test("a record that names no mode reads as the default", () => {
  assert.equal(DEFAULT_MODE, "auto", "Auto is what a new session opens in")
  assert.equal(sessionMode(undefined), "auto", "so a session with no mode runs in Auto")
  assert.equal(sessionMode(null), "auto", "whatever an empty record holds")
})

test("a mode the app knows is kept, and Theseus reads as Auto", () => {
  for (const mode of MODES) assert.equal(sessionMode(mode), mode, mode)
  assert.equal(sessionMode("theseus"), "auto", "the pre-0.42 name for Auto")
})

test("a mode the app cannot read never grants autonomy", () => {
  for (const value of ["chat", "", 42, {}, ["auto"]]) {
    assert.equal(sessionMode(value), "accept_edits", JSON.stringify(value))
  }
})

test("a screen shows Accept edits in Auto's place where nothing answers for it", () => {
  assert.equal(shownMode("auto", true), "auto", "a bot with the plugin runs Auto")
  assert.equal(shownMode("auto", false), "accept_edits", "a bot without one shows what it runs")
  assert.equal(shownMode(undefined, false), "accept_edits", "and an unrecorded mode with it")
  assert.equal(shownMode("plan", false), "plan", "Plan needs no plugin")
  assert.equal(shownMode("accept_edits", true), "accept_edits")
})

test("a word older builds wrote, or one nothing knows, is read before it is shown", () => {
  assert.equal(shownMode("theseus", true), "auto", "the pre-0.42 name for Auto")
  assert.equal(shownMode("theseus", false), "accept_edits")
  assert.equal(shownMode("yolo", true), "accept_edits", "a name nothing knows never draws as Auto")
  assert.equal(shownMode({ mode: "auto" }, true), "accept_edits", "nor does a record shaped wrong")
})
