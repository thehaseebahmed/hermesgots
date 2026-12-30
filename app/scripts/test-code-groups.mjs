/**
 * The sections a session list draws: what the reader pinned, then the section a session's claim puts
 * it in — Waiting for input, Ready, Running, Idle, and the project Sessions tab's Closed — in that
 * fixed order, empty sections dropped, and Closed folded until asked. Ready is the pull request's
 * claim rather than the ladder's (ADR 0208), and the fold only needs the state its row carries.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  CODE_SECTIONS,
  PROJECT_SECTIONS,
  sessionSectionOf,
  sessionSections,
} from "../src/lib/item-groups.ts"

const row = (id, state, pinned = false) => ({ id, state, pinned })
const fold = (rows, sections = CODE_SECTIONS) =>
  sessionSections(
    rows,
    sections,
    (r) => r.state,
    (r) => r.pinned,
  )
const shape = (groups) => groups.map((g) => [g.key, g.label, g.items.map((r) => r.id)])

test("a session's state names its section: a run runs, a wait waits, and put-away ones are Closed", () => {
  assert.equal(sessionSectionOf("working"), "running")
  assert.equal(sessionSectionOf("waiting"), "waiting")
  assert.equal(sessionSectionOf("ready"), "ready")
  assert.equal(sessionSectionOf("idle"), "idle")
  assert.equal(sessionSectionOf("resolved"), "closed")
  assert.equal(sessionSectionOf("archived"), "closed")
})

test("the sections run Pinned, Waiting for input, Ready, Running, Idle, and the project tab's Closed last", () => {
  const rows = [
    row("idle", "idle"),
    row("run", "working"),
    row("wait", "waiting"),
    row("ready", "ready"),
    row("held", "idle", true),
    row("done", "resolved"),
    row("gone", "archived"),
  ]
  assert.deepEqual(shape(fold(rows)), [
    ["pinned", "Pinned", ["held"]],
    ["waiting", "Waiting for input", ["wait"]],
    ["ready", "Ready", ["ready"]],
    ["running", "Running", ["run"]],
    ["idle", "Idle", ["idle"]],
  ])
  assert.deepEqual(shape(fold(rows, PROJECT_SECTIONS)), [
    ["pinned", "Pinned", ["held"]],
    ["waiting", "Waiting for input", ["wait"]],
    ["ready", "Ready", ["ready"]],
    ["running", "Running", ["run"]],
    ["idle", "Idle", ["idle"]],
    ["closed", "Closed", ["done", "gone"]],
  ])
})

test("Code's list stops at Idle: a resolved session is the Resolved pill's, not a section", () => {
  assert.deepEqual([...CODE_SECTIONS], ["pinned", "waiting", "ready", "running", "idle"])
  assert.deepEqual(shape(fold([row("done", "resolved")])), [])
})

test("empty sections are dropped, so no heading is ever drawn with nothing under it", () => {
  assert.deepEqual(shape(fold([row("idle", "idle")])), [["idle", "Idle", ["idle"]]])
})

test("nothing pinned draws no Pinned section", () => {
  assert.deepEqual(
    fold([row("a", "idle"), row("b", "waiting")]).map((g) => g.key),
    ["waiting", "idle"],
  )
})

test("a pinned row is lifted out of the section its state would have given it", () => {
  const groups = fold([row("held", "waiting", true), row("wait", "waiting")], PROJECT_SECTIONS)
  assert.deepEqual(shape(groups), [
    ["pinned", "Pinned", ["held"]],
    ["waiting", "Waiting for input", ["wait"]],
  ])
})

test("a pinned closed session stays in the band, as a pin outlives the session's status", () => {
  const groups = fold([row("held", "resolved", true)], PROJECT_SECTIONS)
  assert.deepEqual(shape(groups), [["pinned", "Pinned", ["held"]]])
})

test("each section keeps the order its rows arrived in", () => {
  const groups = fold([row("newest", "idle"), row("older", "idle"), row("run", "working")])
  assert.deepEqual(
    groups.map((g) => g.items.map((r) => r.id)),
    [["run"], ["newest", "older"]],
  )
})

test("the project tab's Closed is folded until asked; no other section is", () => {
  const groups = fold([row("wait", "waiting"), row("done", "resolved")], PROJECT_SECTIONS)
  assert.deepEqual(
    groups.map((g) => [g.key, Boolean(g.folded)]),
    [
      ["waiting", false],
      ["closed", true],
    ],
  )
})

test("a closed or archived row is Closed whatever its state claims", () => {
  const groups = sessionSections(
    [row("archived", "idle"), row("shut", "working"), row("live", "working")],
    PROJECT_SECTIONS,
    (r) => r.state,
    (r) => r.pinned,
    (r) => r.id !== "live",
  )
  assert.deepEqual(shape(groups), [
    ["running", "Running", ["live"]],
    ["closed", "Closed", ["archived", "shut"]],
  ])
})
