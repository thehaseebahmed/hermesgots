/** The days the leaderboard invitation waits for (`src/lib/leaderboard-invitation.ts`). */
import assert from "node:assert/strict"
import test, { beforeEach } from "node:test"

import { countDay, endInvitation, invitationDue } from "@/lib/leaderboard-invitation"

const noon = (day: number) => new Date(2026, 0, day, 12).getTime()

beforeEach(() => localStorage.clear())

test("three different days make it due, however many messages each holds and however far apart", () => {
  for (const day of [1, 1, 1, 9]) countDay(noon(day))
  assert.equal(invitationDue(), false)
  countDay(noon(30))
  assert.equal(invitationDue(), true)
})

test("ended, it stays ended", () => {
  for (const day of [1, 2, 3]) countDay(noon(day))
  endInvitation()
  for (const day of [4, 5, 6]) countDay(noon(day))
  assert.equal(invitationDue(), false)
})

test("a value this device can't read counts as no days", () => {
  localStorage.setItem("gots-next:leaderboard-invitation", "{nonsense")
  assert.equal(invitationDue(), false)
  countDay(noon(1))
  assert.equal(invitationDue(), false)
})
