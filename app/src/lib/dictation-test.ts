/**
 * Settings › Developer › Dictation test: the same samples given to every Smart model, and to every
 * transcription model where a sample has sound, on this phone or Mac (ADR 0343). This holds the
 * test's shape and the pure rules: when two texts say the same, how a model is scored, who leads and
 * whether that lead means anything. Nothing here touches the app, so the unit tier runs it.
 */
import {
  SMART_ENGINES,
  speechModelsFor,
  type LocalModelId,
  type LocalModelsState,
  type SmartEngineId,
} from "./local-model.ts"

export type HearerId = Exclude<LocalModelId, "smart">

/** An open set of samples, and what its licence asks to be said. */
export interface SampleSet {
  title: string
  licence: string
  url: string
}

/** One sample: the words a cleanup model is given and the words that should be typed. */
export interface TestSample {
  id: string
  heard: string
  wanted: string
  /** Word for word what was said, for a sample with sound: what a transcription model is held to. */
  said?: string
  /** The built-in set it came from; none for a sample made on this device. */
  set?: string
}

/** A sample made on this device; its sound, where it has any, is a row of its own. */
export interface OwnSample extends TestSample {
  createdAt: number
  /** How long its sound runs; none where it has none. */
  audioMs?: number
  country?: string
  language?: string
}

/** A sample's sound: a 16 kHz mono WAV, kept on this device only. */
export interface SampleAudio {
  sampleId: string
  wav: Uint8Array
}

/** What one model made of one sample. */
export interface TestReply {
  text: string
  /** How long it took, not counting loading the model. */
  ms: number
  error?: string
}

type Replies = Record<string, Record<string, TestReply>>

/** One test as this device keeps it, written after every reply so it can be picked up again. */
export interface DictationTest {
  id: string
  createdAt: number
  state: "running" | "finished" | "stopped"
  cleaners: SmartEngineId[]
  hearers: HearerId[]
  /** The samples as they were when it started. */
  samples: TestSample[]
  cleaned: Replies
  heard: Replies
  /** Why a model couldn't run at all, by its id. */
  broken: Record<string, string>
}

// --- whether two texts say the same -------------------------------------------------------------

const ONES =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  )
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ")
const ORDINALS: Record<string, string> = {
  first: "1st",
  second: "2nd",
  third: "3rd",
  fourth: "4th",
  fifth: "5th",
  sixth: "6th",
  seventh: "7th",
  eighth: "8th",
  ninth: "9th",
  tenth: "10th",
}
/** Words two careful people would both be right to keep or drop. */
const OPTIONAL = new Set(
  "so right okay ok alright like basically literally well um uh hmm yeah just actually point percent dollars pounds euros".split(
    " ",
  ),
)

const rawWords = (text: string) =>
  text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/(\d)[,.](?=\d)/g, "$1 ")
    .match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? []

/**
 * The words of a text as they are scored: case, punctuation, whether a number is written in digits
 * and small filler words don't count, since the answer is one person's style and not the only right one.
 */
export function scoredWords(text: string): string[] {
  const words = rawWords(text)
  const out: string[] = []
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]
    if (OPTIONAL.has(word)) continue
    const tens = TENS.indexOf(word)
    if (tens >= 0) {
      const next = ONES.indexOf(words[i + 1] ?? "")
      const unit = next > 0 && next < 10 ? next : 0
      if (unit) i += 1
      out.push(String((tens + 2) * 10 + unit))
    } else if (ONES.includes(word)) out.push(String(ONES.indexOf(word)))
    else out.push(ORDINALS[word] ?? word)
  }
  return out
    .join(" ")
    .replace(/\b(\d+) hundred and (\d+)\b/g, (_, a: string, b: string) => String(+a * 100 + +b))
    .replace(/\b(\d+) hundred\b/g, "$100")
    .replace(/\b(\d+) thousand\b/g, "$1 000")
    .split(" ")
    .filter(Boolean)
}

/** How many words have to be added, dropped or changed to turn one list into the other. */
export function wordEdits(a: string[], b: string[]): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= b.length; j += 1)
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]
}

export const sameWords = (a: string, b: string) =>
  scoredWords(a).join(" ") === scoredWords(b).join(" ")

/** A run of a reply set against its answer: in both, only in the reply, or missing from it. */
export interface DiffRun {
  text: string
  kind: "same" | "extra" | "missing"
}

/** A reply marked up against its answer, word by word, for the eye: case and punctuation don't count. */
export function markReply(reply: string, wanted: string): DiffRun[] {
  const a = reply.split(/\s+/).filter(Boolean)
  const b = wanted.split(/\s+/).filter(Boolean)
  const key = (word: string) => rawWords(word).join(" ")
  const x = a.map(key)
  const y = b.map(key)
  // The longest run of words the two share, worked from the end.
  const table = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      table[i][j] =
        x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
  const runs: DiffRun[] = []
  const add = (text: string, kind: DiffRun["kind"]) => {
    const last = runs.at(-1)
    if (last?.kind === kind) last.text += ` ${text}`
    else runs.push({ text, kind })
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && x[i] === y[j]) {
      add(a[i], "same")
      i += 1
      j += 1
    } else if (j >= b.length || (i < a.length && table[i + 1][j] >= table[i][j + 1])) {
      add(a[i], "extra")
      i += 1
    } else {
      add(b[j], "missing")
      j += 1
    }
  }
  return runs
}

// --- how a model did ----------------------------------------------------------------------------

const middle = (values: number[]) => {
  if (!values.length) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const at = sorted.length >> 1
  return sorted.length % 2 ? sorted[at] : (sorted[at - 1] + sorted[at]) / 2
}

/** The share of an answer's words a set of replies got right, 0 to 1. */
function accuracyOf(pairs: { got: string; answer: string }[]): number | undefined {
  let edits = 0
  let words = 0
  for (const { got, answer } of pairs) {
    const wanted = scoredWords(answer)
    edits += wordEdits(scoredWords(got), wanted)
    words += wanted.length
  }
  return words ? Math.max(0, 1 - edits / words) : undefined
}

/** The words left exactly as they were heard: what any model has to beat. */
export const AS_HEARD = "as-heard"
export type EntrantId = SmartEngineId | typeof AS_HEARD

export interface CleanScore {
  id: EntrantId
  done: number
  /** Samples whose reply says what should be typed. */
  right: number
  /** Of the samples that needed a fix, how many it got right. */
  fixed: number
  /** Of the samples that were already right, how many it left so. */
  kept: number
  accuracy?: number
  /** The middle sample's time; none for the words as heard. */
  ms?: number
}

export const needsFix = (sample: TestSample) => !sameWords(sample.heard, sample.wanted)

function cleanScore(test: DictationTest, id: EntrantId): CleanScore {
  const replies = id === AS_HEARD ? undefined : (test.cleaned[id] ?? {})
  const score: CleanScore = { id, done: 0, right: 0, fixed: 0, kept: 0 }
  const pairs: { got: string; answer: string }[] = []
  const times: number[] = []
  for (const sample of test.samples) {
    const reply = replies ? replies[sample.id] : { text: sample.heard, ms: 0 }
    if (!reply) continue
    score.done += 1
    if (reply.error === undefined) times.push(reply.ms)
    pairs.push({ got: reply.text, answer: sample.wanted })
    if (!sameWords(reply.text, sample.wanted)) continue
    score.right += 1
    if (needsFix(sample)) score.fixed += 1
    else score.kept += 1
  }
  score.accuracy = accuracyOf(pairs)
  if (replies) score.ms = middle(times)
  return score
}

/** Every model that ran and the words as heard, best first: most right, then most words, then quickest. */
export function cleanScores(test: DictationTest): CleanScore[] {
  return [...test.cleaners.filter((id) => !test.broken[id]), AS_HEARD as EntrantId]
    .map((id) => cleanScore(test, id))
    .filter((one) => one.done > 0)
    .sort(
      (a, b) =>
        b.right - a.right ||
        (b.accuracy ?? 0) - (a.accuracy ?? 0) ||
        (a.ms ?? Infinity) - (b.ms ?? Infinity),
    )
}

/** How a sample came out for an entrant: right, wrong, or not run yet. */
export function outcome(test: DictationTest, id: EntrantId, sample: TestSample) {
  const text = id === AS_HEARD ? sample.heard : test.cleaned[id]?.[sample.id]?.text
  return text === undefined ? undefined : sameWords(text, sample.wanted)
}

/**
 * Whether the samples can tell two entrants apart: the sign test over the samples only one of them
 * got right. Under one chance in twenty that a coin would split them so unevenly, they can.
 */
export function toldApart(test: DictationTest, a: EntrantId, b: EntrantId): boolean {
  let onlyA = 0
  let onlyB = 0
  for (const sample of test.samples) {
    const [first, second] = [outcome(test, a, sample), outcome(test, b, sample)]
    if (first === undefined || second === undefined || first === second) continue
    if (first) onlyA += 1
    else onlyB += 1
  }
  const n = onlyA + onlyB
  let chance = 0
  let ways = 1
  for (let k = 0; k <= Math.min(onlyA, onlyB); k += 1) {
    chance += ways / 2 ** n
    ways = (ways * (n - k)) / (k + 1)
  }
  return n > 0 && 2 * chance < 0.05
}

export interface HearScore {
  id: HearerId
  done: number
  accuracy?: number
  ms?: number
}

/** Every transcription model that ran, the one that heard the most words right first. */
export function hearScores(test: DictationTest): HearScore[] {
  return test.hearers
    .filter((id) => !test.broken[id])
    .map((id): HearScore => {
      const replies = test.heard[id] ?? {}
      const ran = test.samples.filter((one) => replies[one.id] && one.said)
      return {
        id,
        done: ran.length,
        accuracy: accuracyOf(
          ran.map((one) => ({ got: replies[one.id].text, answer: one.said ?? "" })),
        ),
        ms: middle(
          ran.filter((one) => replies[one.id].error === undefined).map((one) => replies[one.id].ms),
        ),
      }
    })
    .filter((one) => one.done > 0)
    .sort(
      (a, b) => (b.accuracy ?? 0) - (a.accuracy ?? 0) || (a.ms ?? Infinity) - (b.ms ?? Infinity),
    )
}

/** The samples the most models missed first, so the ones worth reading are at the top. */
export function hardestFirst(test: DictationTest): TestSample[] {
  const missed = (sample: TestSample) =>
    test.cleaners.filter((id) => outcome(test, id, sample) === false).length
  return test.samples
    .map((sample, at) => ({ sample, at, missed: missed(sample) }))
    .sort((a, b) => b.missed - a.missed || a.at - b.at)
    .map((one) => one.sample)
}

// --- what is left to run ------------------------------------------------------------------------

export type TestStep =
  | { kind: "hear"; model: HearerId; sample: TestSample }
  | { kind: "clean"; model: SmartEngineId; sample: TestSample }

/** Every run the test makes, one model at a time, since loading one is the slow part. */
export function stepsOf(test: DictationTest): TestStep[] {
  return [
    ...test.hearers.flatMap((model) =>
      test.samples
        .filter((one) => one.said)
        .map((sample): TestStep => ({ kind: "hear", model, sample })),
    ),
    ...test.cleaners.flatMap((model) =>
      test.samples.map((sample): TestStep => ({ kind: "clean", model, sample })),
    ),
  ]
}

const ranStep = (test: DictationTest, { kind, model, sample }: TestStep) =>
  Boolean(test.broken[model] || (kind === "hear" ? test.heard : test.cleaned)[model]?.[sample.id])

/** The runs still to make, a model that couldn't run at all left out. */
export const stepsLeft = (test: DictationTest) => stepsOf(test).filter((one) => !ranStep(test, one))

// --- a new test ---------------------------------------------------------------------------------

export type SampleSource = "built-in" | "own" | "both"

export interface TestDraft {
  source: SampleSource
  /** Models switched off; every other one on the device takes part. */
  off: string[]
}

export const EMPTY_TEST: TestDraft = { source: "both", off: [] }

/** The models a draft puts in the test: on the device, and not switched off. */
export function pickedModels(draft: TestDraft, state?: LocalModelsState) {
  const ready = (list: { id: string; phase: string }[] | undefined, id: string) =>
    !draft.off.includes(id) && list?.some((one) => one.id === id && one.phase === "ready") === true
  return {
    cleaners: SMART_ENGINES.map((one) => one.id).filter((id) => ready(state?.engines, id)),
    hearers: speechModelsFor(state)
      .map((one) => one.id as HearerId)
      .filter((id) => ready(state?.models, id)),
  }
}

/** The samples a new test takes, from the built-in ones and this device's own. */
export function samplesFor(
  source: SampleSource,
  builtIn: TestSample[],
  own: OwnSample[],
): TestSample[] {
  return [
    ...(source === "own" ? [] : builtIn),
    ...(source === "built-in"
      ? []
      : own.map(({ id, heard, wanted, said }) => ({ id, heard, wanted, ...(said && { said }) }))),
  ]
}

/** The model that writes the next sample's first answer: each in turn, so none sets the answers. */
export function suggester(ready: SmartEngineId[], made: number): SmartEngineId | undefined {
  return ready.length ? ready[made % ready.length] : undefined
}

/** A time a model took: "0.8 s", "12 s". */
export function secondsWords(ms: number): string {
  const seconds = ms / 1000
  return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`
}

/** A share as a whole percent, never rounded up to a perfect one. */
export const percentWords = (share: number) =>
  `${share < 1 ? Math.min(99, Math.round(share * 100)) : 100}%`
