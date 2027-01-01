import assert from "node:assert/strict"
import test from "node:test"

import { contextWords, factsOf } from "../src/lib/model-catalog.ts"
import { chosenOf, pickFields, storedPick, withRecent } from "../src/lib/model-pick.ts"
import { FIRST_SORT, dirOf, nextSort, sortModels } from "../src/lib/model-sort.ts"
import { benchScore } from "../src/lib/rankings.ts"
import { RANKINGS } from "../src/lib/rankings-data.ts"

test("a chat that picked its bot's own model keeps a marker that reads as no pick", () => {
  assert.deepEqual(storedPick(undefined), { provider: "", model: "" })
  assert.equal(chosenOf(storedPick(undefined)), undefined)
  assert.deepEqual(chosenOf({ provider: "a", model: "m" }), { provider: "a", model: "m" })
  assert.deepEqual(pickFields({ provider: "auto", model: "m" }), {})
  assert.deepEqual(pickFields({ provider: "a", model: "m" }), { provider: "a", model: "m" })
})

test("recent picks keep three, newest first, with no repeats", () => {
  const one = { provider: "a", model: "1" }
  const two = { provider: "a", model: "2" }
  const three = { provider: "b", model: "3" }
  const four = { provider: "b", model: "4" }
  assert.deepEqual(withRecent([one, two, three], two), [two, one, three])
  assert.deepEqual(withRecent([one, two, three], four), [four, one, two])
})

test("scores come from the shipped BenchLM copy, whatever the host calls the model", () => {
  const ranked = RANKINGS.items.filter(
    (row) => typeof row.modelKey === "string" && typeof row.score === "number",
  )
  assert.ok(ranked.length >= 2, "shipped rankings carry rows to score")
  const [first, second] = ranked
  const dotted = ranked.find((row) => /\d-\d/.test(row.modelKey)) ?? second
  assert.equal(benchScore(`vendor/${first.modelKey}`), Math.round(first.score))
  assert.equal(
    benchScore(dotted.modelKey.replace(/(\d)-(\d)/g, "$1.$2")),
    Math.round(dotted.score),
  )
  assert.equal(benchScore("my-coder-7b"), undefined)
})

test("models.dev's facts and the sorts that use them", () => {
  const catalog = {
    anthropic: {
      models: {
        "claude-x": {
          limit: { context: 1_000_000 },
          modalities: { input: ["text", "image"] },
          reasoning: true,
          cost: { input: 3, output: 15 },
        },
      },
    },
    other: {
      models: { "cheap-y": { limit: { context: 128_000 }, cost: { input: 0.1, output: 0.3 } } },
    },
  }
  const x = factsOf(catalog, "anthropic", "claude-x")
  assert.deepEqual(x, {
    listed: true,
    context: 1_000_000,
    vision: true,
    reasoning: true,
    tier: 4,
    cost: 30,
  })
  assert.equal(factsOf(catalog, "mine", "cheap-y").tier, 1, "found under any provider")
  assert.equal(factsOf(catalog, "mine", "nope").listed, false)
  assert.equal(contextWords(1_000_000), "1M")
  assert.equal(contextWords(128_000), "128k")
  const rows = ["claude-x", "nope", "cheap-y"]
  const facts = (m) => ({
    ...factsOf(catalog, "anthropic", m),
    score: m === "nope" ? 9 : undefined,
  })
  assert.deepEqual(
    sortModels(rows, "price", (m) => m, facts),
    ["cheap-y", "claude-x", "nope"],
  )
  assert.deepEqual(
    sortModels(rows, "context", (m) => m, facts),
    ["claude-x", "cheap-y", "nope"],
  )
  assert.deepEqual(
    sortModels(rows, "benchlm", (m) => m, facts),
    ["nope", "cheap-y", "claude-x"],
  )
  assert.deepEqual(
    sortModels(rows, "name", (m) => m, facts),
    ["cheap-y", "claude-x", "nope"],
  )
})

test("each sort starts its own way, and picking it again turns it round", () => {
  assert.deepEqual(FIRST_SORT, { key: "name", dir: "up" })
  assert.equal(dirOf("name"), "up", "names A to Z")
  assert.equal(dirOf("price"), "up", "cheapest first")
  assert.equal(dirOf("context"), "down", "largest first")
  assert.equal(dirOf("benchlm"), "down", "highest score first")
  const flipped = nextSort(FIRST_SORT, "name")
  assert.deepEqual(flipped, { key: "name", dir: "down" })
  assert.deepEqual(nextSort(flipped, "name"), { key: "name", dir: "up" })
  assert.deepEqual(nextSort(flipped, "benchlm"), { key: "benchlm", dir: "down" }, "its own way")
  assert.deepEqual(nextSort({ key: "benchlm", dir: "down" }, "benchlm"), {
    key: "benchlm",
    dir: "up",
  })
})

test("a sort turned round reverses what it knows and keeps the unknown last", () => {
  const scores = { a: 70, b: 90, c: 80 }
  const facts = (m) => ({ score: scores[m], cost: scores[m], context: scores[m] })
  const rows = ["a", "nope", "b", "c"]
  assert.deepEqual(
    sortModels(rows, "benchlm", (m) => m, facts),
    ["b", "c", "a", "nope"],
  )
  assert.deepEqual(
    sortModels(rows, "benchlm", (m) => m, facts, "up"),
    ["a", "c", "b", "nope"],
  )
  assert.deepEqual(
    sortModels(rows, "price", (m) => m, facts, "down"),
    ["b", "c", "a", "nope"],
  )
  assert.deepEqual(
    sortModels(rows, "context", (m) => m, facts, "up"),
    ["a", "c", "b", "nope"],
  )
  assert.deepEqual(
    sortModels(rows, "name", (m) => m, facts, "down"),
    ["nope", "c", "b", "a"],
  )
})
