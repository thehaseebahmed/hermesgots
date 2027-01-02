/** The climb's world (`src/lib/leaderboard-climb.ts`): its plots, its hops and the line of its pile. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  Climb,
  DAYS,
  TALLEST,
  YOU,
  SHOWN,
  arc,
  boardPlots,
  ceilingHeight,
  heightLines,
  tokenCeiling,
  plotsOf,
  shownAround,
  stepPile,
} from "../src/lib/leaderboard-climb.ts"

const BOARD = {
  models: ["a", "b"],
  people: [
    { login: "first", parts: [60, 40] },
    { login: "second", parts: [30, 20] },
    { login: "third", parts: [0, 1] },
  ],
}

test("the days climb to the reader's place, and the board stands past it, its leader last", () => {
  const plots = plotsOf(BOARD)
  assert.deepEqual(
    [...plots].sort((a, b) => a.x - b.x).map((p) => p.key),
    [...DAYS, YOU, "third", "second", "first"],
  )
  const h = Object.fromEntries(plots.map((p) => [p.key, p.h]))
  assert.ok(h.day1 < h.day2 && h.day2 < h.day3 && h.day3 < h[YOU])
  assert.equal(h.first, TALLEST)
  assert.equal(h.second, TALLEST / 2, "a tower is in proportion to its tokens")
})

test("an empty board still has the staircase and the reader's place", () => {
  assert.deepEqual(
    plotsOf({ models: [], people: [] }).map((p) => p.key),
    [...DAYS, YOU],
  )
  assert.deepEqual(heightLines(0), [])
})

test("height lines are round counts inside the leader's tower", () => {
  for (const most of [38_400_000, 7, 1_250_000_000]) {
    const lines = heightLines(most)
    assert.ok(lines.length >= 2 && lines.length <= 5)
    for (const line of lines) assert.ok(line.tokens <= most && line.h <= TALLEST)
  }
})

test("a hop leaves from its start, passes its peak and comes down on its end", () => {
  assert.ok(Math.abs(arc(10, 50, 90, 0) - 10) < 1e-9)
  assert.ok(Math.abs(arc(10, 50, 90, 1) - 50) < 1e-9)
  const peak = Math.max(...Array.from({ length: 101 }, (_, i) => arc(10, 50, 90, i / 100)))
  assert.ok(peak > 89.9 && peak <= 90)
})

const run = (climb, seconds) => {
  let moving = true
  for (let t = 0; t < seconds && moving; t += 1 / 60) moving = climb.step(1 / 60)
  return moving
}

test("the bot lands where it was last sent, a change of mind in the air included, and rests", () => {
  const climb = new Climb()
  climb.place(plotsOf(BOARD))
  climb.settle()
  const landed = []
  climb.listen((key) => landed.push(key))
  climb.hop("first")
  run(climb, 0.2)
  climb.hop("second")
  assert.equal(run(climb, 8), false, "nothing moves once it has settled")
  assert.deepEqual(landed, ["second"])
  assert.ok(Math.abs(climb.bot.y - TALLEST / 2) < 0.5)
})

test("the bot rides its tower when the board changes places under it", () => {
  const climb = new Climb()
  climb.place(plotsOf(BOARD))
  climb.stand("second")
  climb.settle()
  const was = climb.bot.x
  const [first, second, third] = BOARD.people
  climb.place(plotsOf({ ...BOARD, people: [{ ...second, parts: [200, 0] }, first, third] }))
  run(climb, 8)
  assert.ok(climb.bot.x > was)
  assert.ok(Math.abs(climb.bot.y - TALLEST) < 0.5)
})

test("however hard a private thing is thrown, the line gives and sends it back", () => {
  const box = { w: 300, h: 170, give: 26 }
  const chips = [0, 1, 2].map((i) => ({ x: i * 90, y: 120, w: 80, h: 44, vx: 0, vy: 0 }))
  chips[1].vy = -9000
  chips[1].vx = 4000
  let hits = 0
  for (let i = 0; i < 120 * 6; i += 1) {
    if (stepPile(chips, box, 1 / 120)) hits += 1
    for (const chip of chips) {
      assert.ok(chip.y >= -box.give, "it never gets past the line's give")
      assert.ok(chip.x >= 0 && chip.x + chip.w <= box.w)
    }
  }
  assert.ok(hits > 0)
  for (const chip of chips) assert.ok(chip.y >= 0, "it comes to rest under the line")
})

test("the board ceiling rounds the largest visible total up in 5,000-token steps", () => {
  const ceiling = (...parts) =>
    tokenCeiling({ models: [], people: parts.map((parts, i) => ({ login: String(i), parts })) })
  assert.equal(ceiling(), 5_000)
  assert.equal(ceiling([0]), 5_000)
  assert.equal(ceiling([18_200], [12_000, 6_700]), 20_000)
  assert.equal(ceiling([20_001], [15_000, 10_000]), 25_000)
  assert.equal(ceiling([9_200_001]), 9_205_000)
})

test("a long board draws the people around the one picked, and stays full at either end", () => {
  assert.deepEqual(shownAround(50, 0), { first: 0, size: SHOWN })
  assert.deepEqual(shownAround(50, 20), { first: 17, size: SHOWN })
  assert.deepEqual(shownAround(50, 49), { first: 43, size: SHOWN })
  assert.deepEqual(shownAround(3, 2), { first: 0, size: 3 }, "a short board never moves")
  assert.deepEqual(shownAround(0, -1), { first: 0, size: 0 })
})

test("the smallest total still has a tower to tap, and its leader stands furthest right", () => {
  const people = [
    { login: "first", parts: [5_000_000_000] },
    { login: "last", parts: [12] },
  ]
  const [first, last] = boardPlots({ models: [], people }, 5_000_000_000)
  assert.equal(first.h, ceilingHeight(2), "the largest reaches the top of the scale")
  assert.ok(last.h >= 24 && last.h < 40)
  assert.ok(first.x > last.x)
})

test("the chart is tallest with every place filled, and lower for a short row", () => {
  assert.equal(ceilingHeight(SHOWN), TALLEST)
  assert.ok(ceilingHeight(1) < ceilingHeight(3))
})
