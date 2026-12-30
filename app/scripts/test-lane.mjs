/**
 * The lane a press carries (`lib/lane.ts`): Home's tree and the Projects list, and the rule a screen
 * reads to hand one on. The tags are what every pane claims a session by, so the shape is pinned here
 * rather than only where a screen draws it.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { HOME_STATE, PROJECTS_STATE, laneState } from "../src/lib/lane.ts"

test("Home's and the Projects list's tags name one lane each", () => {
  assert.deepEqual(HOME_STATE, { home: true })
  assert.deepEqual(PROJECTS_STATE, { projects: true })
})

test("a lane handed on is the lane, and nothing else the address carried", () => {
  assert.deepEqual(laneState({ home: true, quiet: true }), { home: true })
  assert.deepEqual(laneState({ projects: true, project: { id: "p1" } }), { projects: true })
})

test("a state naming no lane hands on nothing", () => {
  // The `code` hint is a pane held while a row loads, not a lane a screen opens something beside, and
  // a bot's old list tag named a pane the app no longer draws.
  assert.equal(laneState({ bot: "bot-1", code: true }), undefined)
  assert.equal(laneState({ code: true }), undefined)
  assert.equal(laneState({ quiet: true, handover: { id: "1" } }), undefined)
  assert.equal(laneState({}), undefined)
  assert.equal(laneState(null), undefined)
  assert.equal(laneState(undefined), undefined)
  assert.equal(laneState("home"), undefined)
})
