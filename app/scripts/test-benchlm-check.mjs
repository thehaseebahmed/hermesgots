import assert from "node:assert/strict"
import test from "node:test"

import {
  chatIdsByProvider,
  checkCoverage,
  classify,
  coverageReport,
  isChatModel,
  validateCatalog,
  validateRankings,
} from "./check-benchlm-matches.mjs"
import { scoreMapOf } from "../src/lib/model-match.ts"

const catalog = {
  anthropic: {
    models: {
      a: { id: "claude-x", modalities: { output: ["text"] } },
      b: { id: "claude-y", modalities: { output: ["text"] } },
      c: { id: "img", modalities: { output: ["image"] } },
    },
  },
}

const rankings = {
  dataAsOf: "2027-01-01",
  items: [{ modelKey: "claude-x", score: 90 }],
}

test("only text-output models count as chat", () => {
  assert.equal(isChatModel({ modalities: { output: ["text"] } }), true)
  assert.equal(isChatModel({ modalities: { output: ["text", "image"] } }), false)
  assert.equal(isChatModel({ modalities: { output: ["audio"] } }), false)
  assert.equal(isChatModel({ modalities: { output: [] } }), false)
  assert.equal(isChatModel({}), false)
})

test("chat ids are collected per provider", () => {
  assert.deepEqual(chatIdsByProvider(catalog, ["anthropic", "xai"]), {
    anthropic: ["claude-x", "claude-y"],
    xai: [],
  })
})

test("classify splits matched and unmatched ids", () => {
  const map = scoreMapOf([{ modelKey: "gpt-oss-20b", score: 18.17 }])
  assert.deepEqual(classify(["gpt-oss:20b", "unknown-model"], map), {
    matched: ["gpt-oss:20b"],
    unmatched: ["unknown-model"],
  })
})

test("coverage counts matched and unranked ids without treating unranked as a failure", () => {
  const map = scoreMapOf(rankings.items)
  const report = coverageReport(
    { anthropic: ["claude-x", "claude-y"], xai: [] },
    map,
    { dataAsOf: "2027-01-01", now: new Date("2027-01-01T00:00:00Z") },
  )
  assert.deepEqual(report.summary.anthropic, {
    checked: 2,
    matched: 1,
    unmatched: 1,
    coverage: 0.5,
  })
  assert.deepEqual(report.summary.xai, {
    checked: 0,
    matched: 0,
    unmatched: 0,
    coverage: null,
  })
  assert.deepEqual(report.totals, { checked: 2, matched: 1, unmatched: 1, coverage: 0.5 })
  assert.deepEqual(report.unmatched, { anthropic: ["claude-y"], xai: [] })
  assert.equal(report.dataAsOf, "2027-01-01")
  assert.equal(report.checkedAt, "2027-01-01T00:00:00.000Z")
})

test("a successful check reports unranked models as coverage rather than throwing", async () => {
  const report = await checkCoverage({
    rankings,
    providers: ["anthropic", "xai"],
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => catalog }),
    now: new Date("2027-01-01T00:00:00Z"),
  })
  assert.equal(report.totals.unmatched, 1)
  assert.deepEqual(report.unmatched.anthropic, ["claude-y"])
})

test("a failed models.dev response rejects instead of reporting zero coverage", async () => {
  await assert.rejects(
    checkCoverage({
      rankings,
      fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    }),
    /models\.dev returned 503/,
  )
})

test("a network failure rejects", async () => {
  await assert.rejects(
    checkCoverage({
      rankings,
      fetchImpl: async () => {
        throw new TypeError("fetch failed")
      },
    }),
    /fetch failed/,
  )
})

test("invalid catalog data is refused", async () => {
  assert.throws(() => validateCatalog([]), /catalog/)
  assert.throws(() => validateCatalog({ anthropic: { models: "many" } }), /models object/)
  assert.throws(() => validateCatalog({ xai: {} }, ["anthropic"]), /provider entries/)
  await assert.rejects(
    checkCoverage({
      rankings,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ["not", "a", "catalog"] }),
    }),
    /catalog/,
  )
})

test("invalid shipped rankings data is refused", async () => {
  assert.throws(() => validateRankings({}), /items/)
  assert.throws(() => validateRankings({ items: [] }), /items/)
  await assert.rejects(
    checkCoverage({
      rankings: { items: "every model" },
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => catalog }),
    }),
    /items/,
  )
})
