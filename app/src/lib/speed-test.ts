/**
 * Settings › Developer › Speed test: the same coding job given to one model on several providers,
 * run, timed and checked on the bot's host (`plugin/speed_test.py`, ADR 0330). This holds the
 * answer's shape and the pure rules the page draws by: which providers serve the same
 * model, what each figure is written as and which contestant leads it. Import-free, so the unit
 * tier runs it; the routes are `speed-test-host.ts`.
 */
import type { ModelMenu } from "@/chat-next/api"
import type { ModelChoice } from "@/lib/db"

export const SPEED_TEST_FEATURE = "speed_test"
export const DEFAULT_RUNS = 5
export const MAX_RUNS = 10
export const MAX_CONTESTANTS = 6

export type SpeedMode = "one" | "side"
export type SpeedState = "running" | "finished" | "stopped" | "interrupted"
export type SessionState =
  "queued" | "running" | "checking" | "passed" | "failed" | "error" | "stopped"

/** A figure over a contestant's sessions: the middle one and the ends. */
export interface Spread {
  median: number
  min: number
  max: number
  n: number
}

export interface SpeedSummary {
  done: number
  passed: number
  counted: number
  fell_back: number
  job_s: Spread | null
  first_token_s: Spread | null
  tokens_per_s: Spread | null
  cache: Spread | null
  calls: Spread | null
  tokens: number
  cost_usd: number | null
  served_as: string[]
}

export interface SpeedSession {
  n: number
  state: SessionState
  error?: string
  check?: string
  reply?: string
  started_at?: number | null
  ended_at?: number | null
  fell_back?: boolean
  cost_usd?: number | null
  calls?: number
  figures?: { first_token_s: number | null; tokens_per_s: number | null; cache: number | null }
}

export interface SpeedContestant extends ModelChoice {
  summary: SpeedSummary
  /** None until its turn comes, or where the test measured none. */
  concurrency?: SpeedConcurrency | null
  sessions?: SpeedSession[]
}

/** How many requests a provider answered at once, and what ended the climb. */
export interface SpeedConcurrency {
  held: number | null
  ended: "top" | "refused" | "slowed"
  at: number
  error?: string
}

export interface SpeedRound {
  n: number
  /** By contestant, 0 to 100; none until every contestant's session of the round has ended. */
  scores: (number | null)[]
  /** The contestants with the round's best score, more than one where they tie. */
  best: number[]
}

export interface SpeedScores {
  rounds: SpeedRound[]
  final: (number | null)[]
  won: number[]
  /** Each scored figure's share of the final score, in percent. */
  weights: Partial<Record<string, number>>
}

export interface SpeedTest {
  id: string
  task: string
  mode: SpeedMode
  runs: number
  state: SpeedState
  created_at: number
  finished_at: number | null
  done: number
  total: number
  probe: boolean
  /** The contestant whose concurrent requests are being measured now. */
  probing?: number | null
  scores: SpeedScores
  contestants: SpeedContestant[]
}

/** A test being set up: the model picked, others added beside it, and which of them all are on. */
export interface SpeedDraft {
  model?: ModelChoice
  extras: ModelChoice[]
  contestants: ModelChoice[]
  runs: number
  mode: SpeedMode
  probe: boolean
}

export const EMPTY_DRAFT: SpeedDraft = {
  extras: [],
  contestants: [],
  runs: DEFAULT_RUNS,
  mode: "one",
  probe: true,
}

// --- the same model elsewhere -------------------------------------------------------------------

/**
 * A model id as every provider might spell it: the last path segment, lower case, dots as dashes,
 * without a `:variant` or a trailing date. `anthropic/claude-sonnet-4.5` and
 * `claude-sonnet-4-5-20250929` are both `claude-sonnet-4-5`.
 */
export function modelKey(id: string) {
  const last = id.split("/").pop() ?? id
  return last
    .toLowerCase()
    .replace(/:.*$/, "")
    .replace(/\./g, "-")
    .replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, "")
}

export const sameChoice = (a: ModelChoice, b: ModelChoice) =>
  a.provider === b.provider && a.model === b.model

/** Everything a draft can put on: the picked model, every other provider that lists it, the extras. */
export function lineup(menu: ModelMenu | null | undefined, draft: SpeedDraft): ModelChoice[] {
  const { model } = draft
  if (!model) return draft.extras
  const key = modelKey(model.model)
  const elsewhere = (menu?.providers ?? []).flatMap((provider) => {
    if (provider.slug === model.provider) return []
    const same = provider.models.find((one) => modelKey(one) === key)
    return same ? [{ provider: provider.slug, model: same }] : []
  })
  const served = [model, ...elsewhere]
  return [...served, ...draft.extras.filter((one) => !served.some((has) => sameChoice(has, one)))]
}

/** The draft with this model picked, on for every provider that has it, as far as a test holds. */
export function pickModel(
  menu: ModelMenu | null | undefined,
  draft: SpeedDraft,
  model: ModelChoice,
): SpeedDraft {
  const next = { ...draft, model, extras: [] }
  return { ...next, contestants: lineup(menu, next).slice(0, MAX_CONTESTANTS) }
}

/** The draft with one more model beside the picked one, on where there is room. */
export function addModel(
  menu: ModelMenu | null | undefined,
  draft: SpeedDraft,
  extra: ModelChoice,
): SpeedDraft {
  const listed = lineup(menu, draft).some((one) => sameChoice(one, extra))
  const extras = listed ? draft.extras : [...draft.extras, extra]
  const on = draft.contestants.some((one) => sameChoice(one, extra))
  return toggle({ ...draft, extras }, extra, on || draft.contestants.length < MAX_CONTESTANTS)
}

export function toggle(draft: SpeedDraft, choice: ModelChoice, on: boolean): SpeedDraft {
  const rest = draft.contestants.filter((one) => !sameChoice(one, choice))
  return { ...draft, contestants: on ? [...rest, choice] : rest }
}

/** A draft that would run a test again as it was. */
export function draftOf(test: SpeedTest): SpeedDraft {
  const contestants = test.contestants.map(({ provider, model }) => ({ provider, model }))
  return {
    model: contestants[0],
    extras: contestants.slice(1),
    contestants,
    runs: test.runs,
    mode: test.mode,
    probe: test.probe,
  }
}

export function providerName(menu: ModelMenu | null | undefined, slug: string) {
  return menu?.providers.find((one) => one.slug === slug)?.name ?? slug
}

// --- words ---------------------------------------------------------------------------------------

export function formatSeconds(s: number) {
  if (s < 10) return `${s.toFixed(s < 1 ? 2 : 1)} s`
  if (s < 60) return `${Math.round(s)} s`
  const m = Math.floor(s / 60)
  const rest = Math.round(s - m * 60)
  return rest ? `${m} min ${rest} s` : `${m} min`
}

export const formatRate = (r: number) => `${r < 10 ? r.toFixed(1) : Math.round(r)} tok/s`
export const formatShare = (f: number) => `${Math.round(f * 100)}%`
export function formatCost(usd: number) {
  if (usd === 0) return "$0"
  if (usd < 0.01) return `$${usd.toFixed(4)}`
  return `$${usd.toFixed(usd < 1 ? 3 : 2)}`
}

/** The lowest and highest of a figure, its unit said once where both ends share it: "53–68 tok/s". */
export function rangeWords(spread: Spread, words: (n: number) => string) {
  if (spread.n < 2 || spread.min === spread.max) return undefined
  const low = words(spread.min)
  const high = words(spread.max)
  const unit = [" tok/s", "%", " s"].find((one) => low.endsWith(one) && high.endsWith(one))
  const minutes = low.includes(" min") || high.includes(" min")
  const bare = unit && !minutes ? low.slice(0, -unit.length) : low
  return `${bare}–${high}`
}

/** One contestant's value of a figure, with the ends its sessions ran between. */
export interface Value {
  value: number
  min?: number
  max?: number
  words: string
  range?: string
}

export interface Figure {
  id: string
  title: string
  /** By contestant, in the test's order. */
  values: (Value | null)[]
  /** Best first: the indexes of the contestants that have a value. */
  order: number[]
  /** The one contestant ahead of the rest, or none where the best is shared or stands alone. */
  leader?: number
  /** Its share of the final score in percent, or none where it isn't scored. */
  weight?: number
}

const SPREADS = [
  { id: "job_s", title: "Job time", better: "low", words: formatSeconds },
  { id: "first_token_s", title: "First token", better: "low", words: formatSeconds },
  { id: "tokens_per_s", title: "Output speed", better: "high", words: formatRate },
  { id: "cache", title: "Cache reads", better: "high", words: formatShare },
] as const

function figure(
  test: SpeedTest,
  id: string,
  title: string,
  better: "low" | "high",
  values: (Value | null)[],
): Figure[] {
  const order = values.flatMap((one, i) => (one ? [i] : []))
  if (!order.length) return []
  const at = (i: number) => values[i]!.value
  order.sort((a, b) => (better === "low" ? at(a) - at(b) : at(b) - at(a)))
  const alone = order.length > 1 && at(order[0]) !== at(order[1])
  return [
    {
      id,
      title,
      values,
      order,
      leader: alone ? order[0] : undefined,
      weight: test.scores.weights[id],
    },
  ]
}

/** Every figure the test has a value for, in the order the page lists them. */
export function figuresOf(test: SpeedTest): Figure[] {
  const spreads = SPREADS.flatMap(({ id, title, better, words }) =>
    figure(
      test,
      id,
      title,
      better,
      test.contestants.map(({ summary }) => {
        const spread = summary[id]
        if (!spread) return null
        const { median, min, max } = spread
        return { value: median, min, max, words: words(median), range: rangeWords(spread, words) }
      }),
    ),
  )
  const concurrent = test.contestants.map(({ concurrency }) =>
    concurrency?.held
      ? {
          value: concurrency.held,
          words: `${concurrency.held}${concurrency.ended === "top" ? "+" : ""}`,
          range: concurrencyEnd(concurrency),
        }
      : null,
  )
  const costs = test.contestants.map(({ summary }) => {
    if (summary.cost_usd == null || !summary.counted) return null
    const value = summary.cost_usd / summary.counted
    return { value, words: formatCost(value) }
  })
  return [
    ...spreads,
    ...figure(test, "concurrency", "Concurrent requests", "high", concurrent),
    ...figure(test, "cost_usd", "Cost per session", "low", costs),
  ]
}

/** What ended the climb: "refused 16", "slowed at 16", or nothing where the largest lot held. */
export function concurrencyEnd(one: SpeedConcurrency) {
  if (one.ended === "top") return undefined
  return one.ended === "refused" ? `refused ${one.at}` : `slowed at ${one.at}`
}

// --- the standings ---------------------------------------------------------------------------------

/** The contestants by final score, best first; the ones with none yet keep the test's order last. */
export function standings(test: SpeedTest) {
  const score = (i: number) => test.scores.final[i] ?? -1
  return test.contestants.map((_, i) => i).sort((a, b) => score(b) - score(a) || a - b)
}

/** The one contestant ahead on the final score, or none where it is shared, zero or not in yet. */
export function winner(test: SpeedTest) {
  const [first, second] = standings(test)
  const top = test.scores.final[first]
  if (!top || second === undefined || test.scores.final[second] === top) return undefined
  return first
}

/** The round being run: the first with a session still to end. */
export function currentRound(test: SpeedTest) {
  const open = (state: SessionState) =>
    state === "queued" || state === "running" || state === "checking"
  for (let n = 0; n < test.runs; n++)
    if (test.contestants.some((one) => open(one.sessions?.[n]?.state ?? "stopped"))) return n + 1
  return undefined
}

export function runningWords(test: SpeedTest) {
  const round = currentRound(test)
  if (round) return `Round ${round} of ${test.runs}`
  return test.probing == null ? "Finishing" : "Concurrent requests"
}

export function stateWords(test: Pick<SpeedTest, "state" | "done" | "total">) {
  if (test.state === "running") return `Running · ${test.done} of ${test.total}`
  if (test.state === "finished") return "Finished"
  if (test.state === "stopped") return "Stopped"
  return "Interrupted"
}

export const SESSION_WORDS: Record<SessionState, string> = {
  queued: "Waiting",
  running: "Running",
  checking: "Checking",
  passed: "Passed",
  failed: "Failed the check",
  error: "Didn't finish",
  stopped: "Stopped",
}

/** A session's figures on one line, the ones it has. */
export function sessionLine(one: SpeedSession) {
  const parts: string[] = []
  if (typeof one.started_at === "number" && typeof one.ended_at === "number")
    parts.push(formatSeconds(one.ended_at - one.started_at))
  if (one.calls) parts.push(`${one.calls} ${one.calls === 1 ? "call" : "calls"}`)
  const f = one.figures
  if (f?.first_token_s != null) parts.push(`${formatSeconds(f.first_token_s)} first token`)
  if (f?.tokens_per_s != null) parts.push(formatRate(f.tokens_per_s))
  if (f?.cache != null) parts.push(`${formatShare(f.cache)} cached`)
  return parts.join(" · ")
}

/** How many sessions a draft would run. */
export const sessionCount = (draft: SpeedDraft) => draft.contestants.length * draft.runs

/** A test named by its model where every contestant runs the same one, else by its first and a count. */
export function testTitle(test: Pick<SpeedTest, "contestants">) {
  const keys = new Set(test.contestants.map((one) => modelKey(one.model)))
  const first = [...keys][0] ?? ""
  return keys.size > 1 ? `${first} + ${keys.size - 1}` : first
}

/** Each contestant's name: its provider, or its model where two share the provider. */
export function contestantNames(
  test: Pick<SpeedTest, "contestants">,
  menu: ModelMenu | null | undefined,
) {
  const slugs = test.contestants.map((one) => one.provider)
  return test.contestants.map((one) =>
    slugs.filter((slug) => slug === one.provider).length > 1
      ? modelKey(one.model)
      : providerName(menu, one.provider),
  )
}
