/**
 * A project's strip and the tab it opens on (G8): Sessions, Library, Pull requests — in that order
 * — and a project that opens on Sessions. A device that still holds a tab this build does not draw
 * (`usage` was one) opens on Sessions rather than on a panel no trigger names.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { OPEN_TAB, PROJECT_TABS, openedTab } from "../src/lib/project-tab.ts"

test("the strip runs Sessions, Library and Pull requests, in that order", () => {
  assert.deepEqual(
    PROJECT_TABS.map((tab) => [tab.id, tab.label]),
    [
      ["sessions", "Sessions"],
      ["library", "Library"],
      ["prs", "Pull requests"],
    ],
    "the three tabs and the words their triggers draw",
  )
})

test("a project opens on Sessions, the strip's first", () => {
  assert.equal(OPEN_TAB, "sessions", "the tab a project opens on")
  assert.equal(PROJECT_TABS[0].id, OPEN_TAB, "and the one the strip draws first")
})

test("a tab this build does not draw answers Sessions", () => {
  assert.equal(openedTab("usage"), "sessions", "Usage was a tab before it became a read")
  assert.equal(openedTab("a-tab-a-later-build-draws"), "sessions", "and so is any other id")
  assert.equal(openedTab(""), "sessions", "even no id at all")
  for (const tab of PROJECT_TABS) assert.equal(openedTab(tab.id), tab.id, `a drawn tab is kept`)
})
