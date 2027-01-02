import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"

import * as baker from "./build-rankings.mjs"
const { DATA, fetchAllRankings, moduleText, refreshRankings } = baker
import { RANKINGS } from "../src/lib/rankings-data.ts"
import { benchScore } from "../src/lib/rankings.ts"

const preface = `# LLMBenchmark.ai

Last data refresh: January 1, 2027 (2027-01-01). The dataset is rebuilt from its sources every day.
`
const model = (slug, rank, score) => `
## ${slug}

URL: https://llmbenchmark.ai/models/${slug}
${rank ? `\n- Overall rank: ${rank} of 2, by the LLMBenchmark Index\n- LLMBenchmark Index: ${score} ±2.1 (90% margin, from 7 of 7 inputs)` : ""}

Benchmark results:

- Unrelated benchmark: 99%
`
const first = model("gpt-6-3-astra", 1, 90.5)
const second = model("claude-opus-5-6", 2, 88.9)
const complete = preface + second + model("unranked") + first
const feed = (text) => async () => new Response(text)

test("bakes the complete published index without upstream benchmark rows", async () => {
  const payload = await fetchAllRankings({
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://llmbenchmark.ai/llms-full.txt")
      assert.equal(options.headers, undefined)
      return new Response(complete)
    },
  })
  assert.deepEqual(payload, {
    dataAsOf: "2027-01-01",
    items: [
      { modelKey: "gpt-6-3-astra", score: 90.5 },
      { modelKey: "claude-opus-5-6", score: 88.9 },
    ],
  })
})

test("a truncated or invalid feed never replaces the existing snapshot", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "rankings-bake-"))
  try {
    const file = path.join(dir, "rankings-data.ts")
    const good = await refreshRankings({ file, fetchImpl: feed(complete) })
    for (const [invalid, error] of [
      [preface + first, /expected 2 ranked models, found 1/],
      [preface + first + first, /duplicate model/],
      [preface + first + model("bad-score", 2, 110), /invalid index row/],
      [preface + first + second.replace("2 of 2", "2 of 3"), /inconsistent ranked count/],
      [
        preface + first + second.replace("- LLMBenchmark Index:", "- Other Index:"),
        /invalid index row/,
      ],
    ]) {
      await assert.rejects(refreshRankings({ file, fetchImpl: feed(invalid) }), error)
      assert.equal(readFileSync(file, "utf8"), good.text)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the picker scores from the snapshot the baker writes", () => {
  assert.equal(readFileSync(DATA, "utf8"), moduleText(RANKINGS))
  const [ranked] = RANKINGS.items
  assert.equal(benchScore(ranked.modelKey), Math.round(ranked.score))
})
