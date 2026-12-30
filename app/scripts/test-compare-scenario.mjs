import assert from "node:assert/strict"
import test from "node:test"
import { compareScenario } from "../src/lib/compare-scenario.ts"
const cell = (score, thin = false) => ({ score, thin, why: [] })
const memo = {
  opts: ["Postgres", "SQLite + sync", "Cosmos DB"],
  rows: [
    { name: "Cost", weight: 5, cells: [cell(9), cell(9), cell(3)] },
    { name: "Works offline", weight: 4, cells: [cell(6), cell(9), cell(6, true)] },
    { name: "Effort to run", weight: 3, cells: [cell(9), cell(5), cell(9)] },
    { name: "Fits your stack", weight: 2, cells: [cell(9), cell(6), cell(4)] },
  ],
  totals: [81, 77, 53],
  best: 0,
  close: 1,
  out: [],
  verdict: [],
  flip: [],
  cases: [],
}
test("reweighting matches the host scale and never mutates the memo", () => {
  const before = structuredClone(memo)
  const base = compareScenario(memo, [5, 4, 3, 2])
  assert.deepEqual(
    base.ranking.map((r) => r.total),
    [81, 77, 53],
  )
  const alternate = compareScenario(memo, [5, 5, 1, 1])
  assert.deepEqual(alternate.leaders, [1])
  assert.equal(alternate.margin, 6)
  assert.equal(alternate.ranking[0].total, 84)
  assert.deepEqual(memo, before)
})
test("ties, missing scores, and hard exclusions cannot silently select a winner", () => {
  const tied = { ...memo, rows: [{ name: "Cost", weight: 1, cells: [cell(9), cell(9), cell(3)] }] }
  assert.deepEqual(compareScenario(tied, [1]).leaders, [0, 1])
  const missing = { ...tied, rows: [{ ...tied.rows[0], cells: [cell(9), cell(null), cell(3)] }] }
  const result = compareScenario(missing, [1])
  assert.equal(result.incomplete, true)
  assert.deepEqual(result.leaders, [])
  assert.equal(result.ranking.find((o) => o.index === 1).total, null)
  const excluded = {
    ...missing,
    out: [
      { option: 1, row: 0, claim: "c1" },
      { option: 0, row: 0, claim: "c2" },
    ],
  }
  assert.deepEqual(compareScenario(excluded, [1]).leaders, [2])
  assert.equal(
    compareScenario(
      { ...excluded, out: [...excluded.out, { option: 2, row: 0, claim: "c3" }] },
      [1],
    ).allOut,
    true,
  )
})
test("rounds exact half scores like the host and retains thin evidence", () => {
  const two = {
    ...memo,
    opts: ["A", "B"],
    rows: [
      { name: "A", weight: 3, cells: [cell(8), cell(8)] },
      { name: "B", weight: 1, cells: [cell(7, true), cell(9)] },
    ],
  }
  const result = compareScenario(two, [3, 1])
  assert.equal(result.ranking.find((o) => o.index === 0).total, 78)
  assert.equal(result.ranking.find((o) => o.index === 1).total, 82)
  assert.equal(result.ranking.find((o) => o.index === 0).thin, 1)
})
