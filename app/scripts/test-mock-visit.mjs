/**
 * The mock's venue rule, which a visit's flows are drawn from: a venue is listed only where every
 * diet asked for is confirmed on it, and wears those diets alone.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { listedVenues, VISIT_OUTPUT } from "./mock-research.mjs"

test("a vegan visit lists the one venue confirmed vegan, wearing that diet alone", () => {
  const listed = listedVenues(VISIT_OUTPUT.venues, ["vegan"])
  assert.equal(listed.length, 1)
  assert.deepEqual(
    listed[0].diets.map((d) => d.diet),
    ["vegan"],
  )
  assert.equal(VISIT_OUTPUT.venues.length - listed.length, 4)
})

test("no diet asked for lists every venue", () => {
  assert.equal(listedVenues(VISIT_OUTPUT.venues, []).length, VISIT_OUTPUT.venues.length)
})
