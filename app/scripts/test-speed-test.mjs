/** Developer's Speed test: which providers serve the same model, how a figure is written, and who leads it. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  addModel,
  concurrencyEnd,
  contestantNames,
  currentRound,
  draftOf,
  EMPTY_DRAFT,
  figuresOf,
  formatCost,
  formatSeconds,
  lineup,
  MAX_CONTESTANTS,
  modelKey,
  pickModel,
  rangeWords,
  runningWords,
  sessionLine,
  standings,
  stateWords,
  testTitle,
  toggle,
  winner,
} from "../src/lib/speed-test.ts"

const menu = {
  providers: [
    {
      slug: "anthropic",
      name: "Anthropic",
      models: ["claude-sonnet-4-5-20250929", "claude-haiku-4-5"],
    },
    { slug: "openrouter", name: "OpenRouter", models: ["anthropic/claude-sonnet-4.5", "x/y"] },
    { slug: "bedrock", name: "Bedrock", models: ["anthropic.claude-haiku"] },
    { slug: "copilot", name: "Copilot", models: ["claude-sonnet-4.5:thinking"] },
  ],
}

test("a model is matched across providers however each spells it", () => {
  assert.equal(modelKey("anthropic/claude-sonnet-4.5"), "claude-sonnet-4-5")
  assert.equal(modelKey("claude-sonnet-4-5-20250929"), "claude-sonnet-4-5")
  assert.equal(modelKey("claude-sonnet-4.5:thinking"), "claude-sonnet-4-5")
  assert.equal(modelKey("gpt-5-2025-08-07"), "gpt-5")
})

const sonnet = { provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }

test("a picked model is on for every provider that lists it, and each can be turned off", () => {
  const draft = pickModel(menu, EMPTY_DRAFT, sonnet)
  assert.deepEqual(draft.contestants, [
    sonnet,
    { provider: "anthropic", model: "claude-sonnet-4-5-20250929" },
    { provider: "copilot", model: "claude-sonnet-4.5:thinking" },
  ])
  const off = toggle(draft, sonnet, false)
  assert.deepEqual(
    off.contestants.map((one) => one.provider),
    ["anthropic", "copilot"],
  )
  assert.equal(lineup(menu, off).length, 3, "a provider turned off is still offered")
})

test("a test never holds more than it may, however many providers have the model", () => {
  const many = {
    providers: Array.from({ length: 9 }, (_, i) => ({
      slug: `p${i}`,
      name: `P${i}`,
      models: ["m"],
    })),
  }
  const draft = pickModel(many, EMPTY_DRAFT, { provider: "p4", model: "m" })
  assert.equal(draft.contestants.length, MAX_CONTESTANTS)
  assert.equal(draft.contestants[0].provider, "p4", "the one picked is always on")
  const more = addModel(many, draft, { provider: "p1", model: "other" })
  assert.equal(more.contestants.length, MAX_CONTESTANTS)
  assert.equal(more.extras.length, 1)
})

test("another model joins the picked one, once, and a finished test can be set up again", () => {
  const haiku = { provider: "anthropic", model: "claude-haiku-4-5" }
  const one = addModel(menu, pickModel(menu, EMPTY_DRAFT, sonnet), haiku)
  const two = addModel(menu, one, haiku)
  assert.deepEqual(two.contestants.at(-1), haiku)
  assert.equal(two.contestants.length, 4)
  assert.equal(lineup(menu, two).length, 4)
  const again = draftOf({ contestants: [sonnet, haiku], runs: 3, mode: "side", probe: false })
  assert.deepEqual(again.contestants, [sonnet, haiku])
  assert.deepEqual([again.runs, again.mode, again.probe], [3, "side", false])
  assert.ok(lineup(menu, again).some((choice) => choice.model === haiku.model))
})

test("seconds read at the precision the size deserves", () => {
  assert.equal(formatSeconds(0.437), "0.44 s")
  assert.equal(formatSeconds(4.21), "4.2 s")
  assert.equal(formatSeconds(42.4), "42 s")
  assert.equal(formatSeconds(192), "3 min 12 s")
  assert.equal(formatSeconds(120), "2 min")
  assert.equal(formatCost(0.0042), "$0.0042")
  assert.equal(formatCost(0.125), "$0.125")
})

const spread = (median) => ({ median, min: median, max: median, n: 1 })
const contestant = (job, more = {}) => ({
  provider: "p",
  model: "m",
  summary: { job_s: job === undefined ? null : spread(job), counted: 2, cost_usd: null },
  ...more,
})
const held = (contestants, scores = {}) => ({
  contestants,
  scores: { rounds: [], final: [], won: [], weights: {}, ...scores },
})
const only = (test, id) => figuresOf(test).find((one) => one.id === id)

test("a figure is ordered best first by its own direction, and led only by one alone in front", () => {
  const job = only(held([contestant(30), contestant(20), contestant()]), "job_s")
  assert.deepEqual([job.order, job.leader], [[1, 0], 1])
  assert.equal(only(held([contestant(20), contestant(20)]), "job_s").leader, undefined, "a tie")
  assert.equal(only(held([contestant(20), contestant()]), "job_s").leader, undefined, "one value")
  const many = [
    contestant(1, { concurrency: { held: 8, ended: "refused", at: 16 } }),
    contestant(1, { concurrency: { held: 32, ended: "top", at: 32 } }),
    contestant(1, { concurrency: { held: null, ended: "refused", at: 1 } }),
  ]
  const concurrent = only(held(many, { weights: { concurrency: 15 } }), "concurrency")
  assert.deepEqual([concurrent.order, concurrent.leader, concurrent.weight], [[1, 0], 1, 15])
  assert.deepEqual(
    concurrent.values.map((one) => one?.words),
    ["8", "32+", undefined],
  )
  assert.equal(concurrencyEnd({ held: 4, ended: "slowed", at: 8 }), "slowed at 8")
})

test("cost is by the session, so a provider that ran fewer isn't the cheaper for it", () => {
  const cost = (usd, counted) => ({
    provider: "p",
    model: "m",
    summary: { cost_usd: usd, counted },
  })
  assert.equal(only(held([cost(0.2, 1), cost(0.5, 5)]), "cost_usd").leader, 1)
})

test("the standings run best first and name a winner only where one is ahead", () => {
  const three = [contestant(1), contestant(1), contestant(1)]
  const test = held(three, { final: [70, 90, null] })
  assert.deepEqual([standings(test), winner(test)], [[1, 0, 2], 1])
  assert.equal(winner(held(three, { final: [90, 90, 10] })), undefined, "a tie")
  assert.equal(winner(held(three, { final: [0, 0, 0] })), undefined, "nothing passed")
  assert.equal(winner(held([contestant(1)], { final: [null] })), undefined)
})

test("a running test says its round, then its concurrent requests", () => {
  const lane = (...states) => ({ sessions: states.map((state) => ({ state })) })
  const test = { runs: 2, contestants: [lane("passed", "running"), lane("passed", "queued")] }
  assert.equal(currentRound(test), 2)
  assert.equal(runningWords(test), "Round 2 of 2")
  const over = { runs: 1, contestants: [lane("passed"), lane("error")], probing: 0 }
  assert.equal(runningWords(over), "Concurrent requests")
})

test("a test and a session are put in words", () => {
  assert.equal(stateWords({ state: "running", done: 3, total: 10 }), "Running · 3 of 10")
  assert.equal(stateWords({ state: "interrupted", done: 3, total: 10 }), "Interrupted")
  assert.equal(
    sessionLine({
      n: 1,
      state: "passed",
      started_at: 100,
      ended_at: 142,
      calls: 6,
      figures: { first_token_s: 0.6, tokens_per_s: 71.2, cache: 0.64 },
    }),
    "42 s · 6 calls · 0.60 s first token · 71 tok/s · 64% cached",
  )
  assert.equal(sessionLine({ n: 2, state: "queued" }), "")
  const same = {
    contestants: [
      { provider: "anthropic", model: "a/claude" },
      { provider: "openrouter", model: "claude" },
    ],
  }
  assert.equal(testTitle(same), "claude")
  assert.deepEqual(contestantNames(same, menu), ["Anthropic", "OpenRouter"])
  const mixed = {
    contestants: [
      { provider: "anthropic", model: "a" },
      { provider: "anthropic", model: "b" },
    ],
  }
  assert.equal(testTitle(mixed), "a + 1")
  assert.deepEqual(contestantNames(mixed, menu), ["a", "b"], "one provider is told by its models")
})

test("a range says its unit once where both ends share it", () => {
  const rate = (r) => `${Math.round(r)} tok/s`
  assert.equal(rangeWords({ median: 60, min: 53, max: 68, n: 5 }, rate), "53–68 tok/s")
  assert.equal(rangeWords({ median: 60, min: 49, max: 85, n: 5 }, formatSeconds), "49 s–1 min 25 s")
  assert.equal(
    rangeWords({ median: 90, min: 70, max: 85, n: 5 }, formatSeconds),
    "1 min 10 s–1 min 25 s",
  )
  assert.equal(rangeWords({ median: 60, min: 60, max: 60, n: 5 }, rate), undefined)
  assert.equal(rangeWords({ median: 60, min: 53, max: 68, n: 1 }, rate), undefined)
})
