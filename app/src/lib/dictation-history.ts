/**
 * The Dictation page's History rules: which day a row belongs under and what that day is called
 * (Today, Yesterday, then Dec 15), the two texts a detail sheet draws, what tidied them, and the
 * small words a row and its sheet use. Import-free, so the unit tier pins them without a host.
 */
import type { HostDictation } from "./dictation-take.ts"
import { numberWords } from "./format.ts"

/** The rows History loads per page, as the reader scrolls to the bottom. */
export const HISTORY_PAGE = 25

/** The instant a row is placed by: the host's clock where it has one, the device's until then. */
export function orderOf(row: Pick<HostDictation, "at" | "seenAt">): number {
  return row.seenAt || row.at
}

/** The local calendar day a row falls in, as `2026-12-17`. */
export function dayKey(at: number): string {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`
}

function startOfDay(at: number): Date {
  const date = new Date(at)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** Today and Yesterday by calendar day, then “Dec 15” (with the year when it is another one). */
export function dayLabel(at: number, now = Date.now(), locale?: string): string {
  const today = startOfDay(now)
  const day = startOfDay(at)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (day.getTime() === today.getTime()) return "Today"
  if (day.getTime() === yesterday.getTime()) return "Yesterday"
  const sameYear = day.getFullYear() === today.getFullYear()
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(day)
}

export interface DayGroup<T> {
  key: string
  label: string
  rows: T[]
}

/** Rows into day groups, in the order they arrive (newest first, as the host pages them). */
export function byDay<T extends Pick<HostDictation, "at" | "seenAt">>(
  rows: T[],
  now = Date.now(),
  locale?: string,
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = []
  for (const row of rows) {
    const key = dayKey(orderOf(row))
    const last = groups.at(-1)
    if (last?.key === key) last.rows.push(row)
    else groups.push({ key, label: dayLabel(orderOf(row), now, locale), rows: [row] })
  }
  return groups
}

/** That count with its noun: “1 word”, “12 words”. */
export function wordsLabel(words: number): string {
  return `${numberWords(words)} ${words === 1 ? "word" : "words"}`
}

/**
 * The two texts one take draws, as the sheet sets them apart: heard only, tidied only, or both. A row
 * its cleanup left alone carries one text and `unchanged`, so the sheet can say which cleanup ran
 * rather than drawing nothing at all.
 */
export function textsOf(row: Pick<HostDictation, "text" | "heard" | "level">): {
  heard?: string
  tidied?: string
  /** A cleanup ran and left the words exactly as they were heard. */
  unchanged?: boolean
} {
  const tidied = row.text.trim()
  const heard = (row.heard ?? "").trim()
  if (!heard) return { tidied }
  if (heard === tidied) return { heard, ...(row.level ? { unchanged: true } : {}) }
  return { heard, tidied }
}

const LEVEL_NAMES: Record<string, string> = {
  none: "None",
  light: "Light",
  medium: "Medium",
  high: "High",
  smart: "Muesli Cleanup 0.8B",
}

/**
 * Who heard a take and with which model: `Cohere Transcribe 2 Nano` for a take transcribed on the phone,
 * `groq/whisper-large-v3` for a host's speech model.
 */
export function transcriberOf(
  row: Pick<HostDictation, "provider" | "model">,
): string | null {
  if (row.provider === "Local") return row.model || "Local"
  const who = [row.provider, row.model].filter(Boolean).join("/")
  return who || null
}

/**
 * What tidied a take, as the subtext under its cleaned-up words: the level it ran at, and nothing
 * else. Who heard the take is the transcriber's, already named under Transcribed — the model that
 * listened did not do the cleaning, so it is not named twice for it.
 */
export function tidiedLine(row: Pick<HostDictation, "level">): string | null {
  const level = row.level && LEVEL_NAMES[row.level] ? row.level : undefined
  return level ? LEVEL_NAMES[level] : null
}

const clockFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

/** The time of day a take was said, as the sheet's title. */
export function clockOf(at: number): string {
  return clockFormat.format(at)
}

/** How long the words took to say, in the app's own duration wording. */
export function spokenLabel(ms: number): string {
  const duration =
    ms < 60_000
      ? `${Math.max(0.1, ms / 1000).toFixed(1)}s`
      : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`
  return `${duration} spoken`
}
