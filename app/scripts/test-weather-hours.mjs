/** When a place's home screen has weather: which hours of the day, and how many days of the week. */
import assert from "node:assert/strict"
import test from "node:test"

import { DAYS_A_WEEK, weatherAt } from "../src/lib/weather-hours.ts"

/** Every date from Monday 28 December 2026 on, for a year of whole weeks. */
const weeks = Array.from({ length: 52 }, (_, week) =>
  Array.from({ length: 7 }, (_, day) => [2026, 11, 28 + week * 7 + day]),
)
const at = ([y, m, d], hour, minute = 0) => weatherAt(new Date(y, m, d, hour, minute))

test("no week has weather on more than its days, mornings and evenings alike", () => {
  for (const week of weeks) {
    const mornings = week.filter((date) => at(date, 8))
    assert.equal(mornings.length, DAYS_A_WEEK)
    assert.deepEqual(week.filter((date) => at(date, 20)), mornings)
  }
})

test("the days change from week to week, and every weekday gets its turn", () => {
  const picks = weeks.map((week) => week.map((date) => (at(date, 8) ? 1 : 0)).join(""))
  assert.ok(new Set(picks).size > 10)
  for (let day = 0; day < 7; day++) assert.ok(picks.some((pick) => pick[day] === "1"))
})

test("a sun from 8 to 10 in the morning, a night sky from 8 to 10 in the evening, else nothing", () => {
  const date = weeks[0].find((one) => at(one, 8))
  assert.equal(at(date, 7, 59), undefined)
  assert.equal(at(date, 8), "sunny")
  assert.equal(at(date, 9, 59), "sunny")
  assert.equal(at(date, 10), undefined)
  assert.equal(at(date, 19, 59), undefined)
  assert.equal(at(date, 20), "night")
  assert.equal(at(date, 21, 59), "night")
  assert.equal(at(date, 22), undefined)
})
