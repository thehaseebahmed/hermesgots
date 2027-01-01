// Reports which chat model ids from models.dev have no LLMBenchmark Index score.
// Plain string matching only (no AI). Unranked models are expected and reported as coverage; the
// check fails only when models.dev or the shipped rankings cannot be read or are invalid.
//
// The scores come from the payload the build ships (`src/lib/rankings-data.ts`), the same module the
// picker scores from, so the ids are checked against what the app really has rather than against a
// deployed function. `scripts/build-rankings.mjs` refreshes that file from LLMBenchmark.ai's
// complete published index; the weekly job in `.github/workflows/rankings-match.yml` runs it before
// this check.
//
// Usage: node scripts/check-benchlm-matches.mjs [--report <path>]

import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { scoreFor, scoreMapOf } from "../src/lib/model-match.ts"
import { MODELS_DEV_URL } from "../src/lib/models-dev.ts"
import { RANKINGS } from "../src/lib/rankings-data.ts"

const PROVIDERS = ["github-copilot", "ollama-cloud", "anthropic", "deepseek", "xai"]

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value)

// Chat models produce text and nothing else (drops image, audio, video, embedding).
export function isChatModel(model) {
  const output = model?.modalities?.output
  if (!Array.isArray(output) || !output.includes("text")) return false
  return !output.some((m) => ["image", "audio", "video", "embedding"].includes(m))
}

// Returns the chat model ids of the given providers, keyed by provider.
export function chatIdsByProvider(catalog, providers = PROVIDERS) {
  const out = {}
  for (const provider of providers) {
    const models = catalog?.[provider]?.models ?? {}
    out[provider] = Object.values(models)
      .filter(isChatModel)
      .map((m) => m.id)
      .sort()
  }
  return out
}

// Splits ids into matched and unmatched using the same rules as the picker.
export function classify(ids, map) {
  const matched = []
  const unmatched = []
  for (const id of ids) {
    const score = scoreFor(map, id)
    if (score === undefined) unmatched.push(id)
    else matched.push(id)
  }
  return { matched, unmatched }
}

/** A catalog shaped like models.dev's: an object with a models object per provider. */
export function validateCatalog(catalog, providers = PROVIDERS) {
  if (!isObject(catalog)) {
    throw new Error("models.dev answered no catalog: expected an object keyed by provider")
  }
  if (!providers.some((provider) => isObject(catalog[provider]))) {
    throw new Error("models.dev answered no provider entries for the checked providers")
  }
  for (const provider of providers) {
    const entry = catalog[provider]
    if (entry === undefined) continue
    if (!isObject(entry) || (entry.models !== undefined && !isObject(entry.models))) {
      throw new Error(`models.dev's ${provider} entry is not a models object`)
    }
  }
  return catalog
}

/** The shipped rankings the check reads: rows with an id and score in the consumer's interface. */
export function validateRankings(rankings) {
  if (
    !isObject(rankings) ||
    !Array.isArray(rankings.items) ||
    rankings.items.length === 0 ||
    !rankings.items.every(isObject)
  ) {
    throw new Error("the shipped rankings payload has no items rows")
  }
  return rankings
}

/** Coverage counts per provider and in total, plus the unranked ids that were seen. */
export function coverageReport(idsByProvider, map, { dataAsOf = null, now = new Date() } = {}) {
  const summary = {}
  const unmatched = {}
  for (const [provider, ids] of Object.entries(idsByProvider)) {
    const { matched, unmatched: missing } = classify(ids, map)
    summary[provider] = {
      checked: ids.length,
      matched: matched.length,
      unmatched: missing.length,
      coverage: ids.length ? matched.length / ids.length : null,
    }
    unmatched[provider] = missing
  }
  const totals = { checked: 0, matched: 0, unmatched: 0 }
  for (const row of Object.values(summary)) {
    totals.checked += row.checked
    totals.matched += row.matched
    totals.unmatched += row.unmatched
  }
  totals.coverage = totals.checked ? totals.matched / totals.checked : null
  return {
    checkedAt: now.toISOString(),
    dataAsOf,
    summary,
    totals,
    unmatched,
  }
}

/**
 * Reads models.dev, matches its chat ids against the shipped rankings, and returns the coverage
 * report. Unranked ids are expected coverage gaps, not failures; unreadable or invalid input rejects.
 */
export async function checkCoverage({
  url = MODELS_DEV_URL,
  fetchImpl = fetch,
  rankings = RANKINGS,
  providers = PROVIDERS,
  now,
} = {}) {
  validateRankings(rankings)
  const response = await fetchImpl(url)
  if (!response.ok) throw new Error(`models.dev returned ${response.status}`)
  const catalog = validateCatalog(await response.json(), providers)
  const ids = chatIdsByProvider(catalog, providers)
  const total = Object.values(ids).reduce((count, list) => count + list.length, 0)
  if (total === 0) throw new Error("models.dev listed no chat models for the checked providers")
  const map = scoreMapOf(rankings.items)
  return coverageReport(ids, map, { dataAsOf: rankings.dataAsOf ?? null, now })
}

async function main() {
  const reportIdx = process.argv.indexOf("--report")
  const reportPath = reportIdx > -1 ? process.argv[reportIdx + 1] : null

  const report = await checkCoverage()
  if (reportPath) writeFileSync(reportPath, JSON.stringify(report, null, 2))

  console.log(JSON.stringify(report.summary, null, 2))
  const { checked, matched, unmatched, coverage } = report.totals
  const percent = coverage === null ? "n/a" : `${(coverage * 100).toFixed(1)}%`
  if (unmatched) {
    console.log(
      `${matched}/${checked} chat ids have an LLMBenchmark Index score (${percent} coverage); ` +
        `${unmatched} are unranked and reported only.`,
    )
  } else {
    console.log(`All ${checked} chat ids have an LLMBenchmark Index score (${percent} coverage).`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err)
    process.exit(2)
  })
}
