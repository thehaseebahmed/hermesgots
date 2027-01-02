/**
 * A clarify call as its Receipt card: the questions it asked, the choices it offered, what the
 * reader picked, any words of their own, and how each question ended. One reader covers the live
 * answer written onto the call and the transcript's copy after a reload.
 */
import { clarifyRead, questionAt, SKIP_WORD, skipped } from "./clarify.ts"
import { questionsOf } from "./clarify-questions.ts"
import { unhinted } from "./run-prompt.ts"

export type ReceiptState = "answered" | "skipped" | "unanswered"

export interface ReceiptChoice {
  text: string
  picked: boolean
  recommended?: boolean
}

export interface ReceiptQuestion {
  question: string
  choices: ReceiptChoice[]
  /** Typed words that were not one of the offered choices. */
  words?: string
  state: ReceiptState
  /** True where any choice is longer than 28 characters, so the card lists rows. */
  list: boolean
  multi: boolean
  /** Over four choices: the indexes shown before a tap, in Hermes's order. */
  shown?: number[]
}

export interface Receipt {
  questions: ReceiptQuestion[]
}

/** One question a timed-out card answered: its place in the set and what the reader gave. */
export interface AnswerEntry {
  /** The question's place in the card, from zero, so "1 of 2" and "Q1." name the same question. */
  at: number
  question: string
  answers: string[]
  words?: string
}

/**
 * What a timed-out card sends when the reader answers its questions anyway: a numbered "Q1." line
 * for each answered question and a numbered "A1." line under it, with a blank line between pairs, so
 * a bot reading a new turn knows which question each answer belongs to without the dead call.
 * Several picks read as one line in the order they were picked, and words of the reader's own go on
 * a line after them — nothing they gave is dropped. Nothing to say is no message.
 */
export function answerText(entries: AnswerEntry[]): string {
  return entries
    .map((entry) => {
      const picks = entry.answers.map((one) => one.trim()).filter(Boolean)
      const own = entry.words?.trim() ?? ""
      const said = [picks.length ? picks.join(", ") : "", own].filter(Boolean).join("\n")
      const question = entry.question.trim()
      if (!question || !said) return ""
      const number = entry.at + 1
      return `Q${number}. ${question}\nA${number}. ${said}`
    })
    .filter(Boolean)
    .join("\n\n")
}

export interface ClarifyCall {
  arguments?: string
  label?: string
  result?: string
}

/** Hermes's mark on the choice it recommends, stripped from every choice the card draws. */
const RECOMMENDED = / \(Recommended\)$/i

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []

const listOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value])
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim())

const plain = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

const choicesOf = (value: unknown): { text: string; recommended?: true }[] => {
  const seen = new Set<string>()
  const choices: { text: string; recommended?: true }[] = []
  for (const raw of strings(value)) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const recommended = RECOMMENDED.test(trimmed)
    const text = recommended ? trimmed.replace(RECOMMENDED, "").trim() : trimmed
    if (!text || seen.has(text)) continue
    seen.add(text)
    choices.push({ text, ...(recommended ? { recommended: true as const } : {}) })
  }
  return choices
}

/** The choices shown before a fold: every pick and the mark, then the first others until three. */
function shownOf(choices: ReceiptChoice[]): number[] | undefined {
  if (choices.length <= 4) return undefined
  const visible = new Set<number>()
  choices.forEach((choice, at) => {
    if (choice.picked || choice.recommended) visible.add(at)
  })
  for (let at = 0; at < choices.length && visible.size < 3; at++) visible.add(at)
  if (visible.size >= choices.length) return undefined
  return [...visible].sort((a, b) => a - b)
}

function stateOf(
  raw: Record<string, unknown>,
  outcome: string | undefined,
  skipWord: boolean,
): ReceiptState {
  const status = typeof raw.status === "string" ? raw.status : undefined
  // A response answered before the call's wait ran out stays answered: the outcome grades only the
  // questions nothing answered, so a later question's timeout never erases an earlier pick.
  if (skipWord) return "skipped"
  if (status === "answered") return "answered"
  if ((outcome !== undefined && outcome !== "submitted") || status === "unanswered")
    return "unanswered"
  if (status === "skipped") return "skipped"
  return "answered"
}

/** One response as its question: its words, offered choices and state. */
function questionOf(
  raw: Record<string, unknown>,
  outcome: string | undefined,
  asked?: { question: string; choices?: string[]; multiSelect?: boolean },
): ReceiptQuestion | undefined {
  const fromResult = typeof raw.question === "string" ? raw.question.trim() : ""
  const question = unhinted(asked?.question ?? fromResult).trim()
  if (!question) return undefined
  const offered = asked?.choices?.length ? asked.choices : strings(raw.choices_offered)
  const offerSkip = offered.some((one) => one.trim().toLowerCase() === SKIP_WORD)
  const state = stateOf(raw, outcome, skipped(raw) && !offerSkip)
  const choices: ReceiptChoice[] = choicesOf(offered).map((choice) => ({
    ...choice,
    picked: false,
  }))
  const answers = state === "answered" ? listOf(raw.user_response) : []
  const own: string[] = []
  for (const answer of answers) {
    const found = choices.find((choice) => choice.text === answer)
    if (found) found.picked = true
    else if (!offered.some((one) => one.trim() === answer)) own.push(answer)
  }
  const words = own.length ? own.join("\n") : undefined
  return {
    question,
    choices,
    ...(words ? { words } : {}),
    state,
    list: choices.some((choice) => choice.text.length > 28),
    multi: Boolean(asked?.multiSelect ?? raw.multi_select),
    ...(shownOf(choices) ? { shown: shownOf(choices) } : {}),
  }
}

/** The question an older call's arguments carry: a `questions` list or the one top-level question. */
function questionFromArgs(argumentsText?: string): string {
  if (!argumentsText) return ""
  const fromList = questionsOf(argumentsText)[0]?.question ?? ""
  if (fromList) return fromList
  try {
    const body = plain(JSON.parse(argumentsText))
    return typeof body?.question === "string" ? body.question.trim() : ""
  } catch {
    return ""
  }
}

/** An older result that carries no responses: its question from the call's label and its answers. */
function oldReceipt(result: string, label?: string, argumentsText?: string): Receipt | null {
  const parsed = (() => {
    try {
      return JSON.parse(result) as unknown
    } catch {
      return undefined
    }
  })()
  const body = plain(parsed)
  const fromArgs = questionFromArgs(argumentsText)
  const fromBody = typeof body?.question === "string" ? body.question.trim() : ""
  const fallback = label ? unhinted(label.trim()).trim() : unhinted(fromArgs || fromBody).trim()
  const read = clarifyRead(result, fallback || undefined)
  const outcome =
    typeof body?.outcome === "string"
      ? body.outcome
      : body?.timed_out === true
        ? "timed_out"
        : undefined
  const questions: ReceiptQuestion[] = []
  for (const asked of read.asked) {
    const question = unhinted(asked.question ?? fallback).trim()
    if (!question) continue
    const answers = asked.answers
    const state: ReceiptState = answers.length
      ? "answered"
      : outcome !== undefined && outcome !== "submitted"
        ? "unanswered"
        : "skipped"
    const choices: ReceiptChoice[] = answers.map((text) => ({ text, picked: true }))
    questions.push({
      question,
      choices,
      state,
      list: choices.some((choice) => choice.text.length > 28),
      multi: Array.isArray(body?.user_response),
    })
  }
  return questions.length ? { questions } : null
}

/**
 * A clarify call as its card, or null while it still waits or carries nothing it can draw. The
 * call's arguments give the questions and their order; its result gives each answer and state. A
 * call with no arguments yet — one the stream rebuilt before its transcript row landed — reads its
 * questions and offered choices from the result itself.
 */
export function receiptOf(call: ClarifyCall): Receipt | null {
  if (!call.result || !call.result.trim()) return null
  const parsed = (() => {
    try {
      return JSON.parse(call.result) as unknown
    } catch {
      return undefined
    }
  })()
  const body = plain(parsed)
  if (!Array.isArray(body?.responses)) return oldReceipt(call.result, call.label, call.arguments)

  const outcome =
    typeof body.outcome === "string"
      ? body.outcome
      : body.timed_out === true
        ? "timed_out"
        : undefined
  const asked = questionsOf(call.arguments ?? "")
  const pairs = body.responses
    .map((entry, at) => {
      const raw = plain(entry)
      if (!raw) return undefined
      const said = typeof raw.question === "string" ? raw.question.trim() : ""
      const index = said ? questionAt(asked, said) : at < asked.length ? at : -1
      return { raw, at, index }
    })
    .filter((one): one is { raw: Record<string, unknown>; at: number; index: number } =>
      Boolean(one),
    )
    .sort((a, b) => {
      const ak = a.index >= 0 ? a.index : asked.length + a.at
      const bk = b.index >= 0 ? b.index : asked.length + b.at
      return ak - bk
    })
  const questions = pairs.flatMap(({ raw, index }) => {
    const meta = index >= 0 ? asked[index] : undefined
    const one = questionOf(raw, outcome, meta)
    return one ? [one] : []
  })
  return questions.length ? { questions } : null
}
