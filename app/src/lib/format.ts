import type { Message } from "@/lib/db"
import { formatRelative } from "./relative.ts"
import { activityOf } from "./tools.ts"

export { formatRelative }

export function formatDuration(ms: number) {
  if (ms < 60_000) return `${Math.max(0.1, ms / 1000).toFixed(1)}s`
  const minutes = Math.floor(ms / 60_000)
  return `${minutes}m ${Math.round((ms % 60_000) / 1000)}s`
}

/**
 * A day as the app writes one wherever a date stands alone: 3 Mar 2026. The formatter is built
 * once, since a list asks this on every row it draws.
 */
const DATE = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
})

export function formatDate(at: number | string | Date) {
  return DATE.format(new Date(at))
}

const LONG_DATE = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "long",
  year: "numeric",
})

/** A day with its month spelled out ("December 2, 2026"), for a row a date names on its own. */
export function formatLongDate(at: number | string | Date) {
  return LONG_DATE.format(new Date(at))
}

const DAY_MS = 86_400_000

/**
 * A project's "when": how long ago it was, for anything inside a day, and the date beside it before
 * that. `now` is the caller's own clock — a list reads it once per visit — so nothing here waits on
 * a timer.
 */
export function formatWhen(at: number, now: number) {
  if (now - at < DAY_MS) return formatRelative(at, now)
  return formatDate(at)
}

/** The twelve month names, in order, without asking a locale what it calls them. */
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]

/** Compact token counts: 950, 12.3k, 339k, 1M. */
export function formatTokens(tokens: number) {
  const compact = (value: number, unit: string) =>
    `${value < 10 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)}${unit}`
  if (tokens >= 1_000_000) return compact(tokens / 1_000_000, "M")
  if (tokens >= 1_000) return compact(tokens / 1_000, "k")
  return String(tokens)
}

/**
 * A count with its thousands grouped, and nothing shortened: 950, 20,000, 1,234,567. A reply's
 * stats are a record rather than a meter, so a number there is read as itself, and `1.2M` would
 * cost the reader the one thing the row is for.
 */
export function formatCount(value: number) {
  if (!Number.isFinite(value)) return "0"
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
}

/**
 * A list as a sentence names it: "maze", "maze and engine", "maze, engine, and notes". Built once,
 * since a row asks it on every draw, and in the reader's own locale — the app says a list the way
 * the device does.
 */
const WORD_LIST = new Intl.ListFormat(undefined, { type: "conjunction" })

export function joinWords(list: string[]) {
  return WORD_LIST.format(list)
}

/** What the chat says while the run waits on a question: its status line and the thread's own. */
export const WAITING_FOR_ANSWER = "Waiting for your answer"

/** What the status line says while the run waits on an approval, in the same place as the answer's. */
export const WAITING_FOR_APPROVAL = "Waiting for your approval…"

/** What a send is turned down with while the run is held on a prompt. */
export const WAITING_ON_ANSWER = "The bot is waiting on your answer"

/** What a message the host never took is kept under, in the thread and where the send was made. */
export const NOT_TAKEN = "This host didn't take the message."

/** How many subagents a session has at work, in words: the **Subagent count**'s own. */
export const subagentCountLabel = (count: number) =>
  `${count} subagent${count === 1 ? "" : "s"} running`

/** The two activity lines the status line dresses in a rotating word (`busy-words.ts`). Declared
 * here, where every caller words a line, so the pool's module imports them rather than the reverse. */
export const THINKING_ACTIVITY = "Thinking…"
export const WRITING_ACTIVITY = "Writing…"

/** The line a canvas's preview says under the Canvas icon while its bot has not written the first
 * version yet, and what the canvas's tile says in the list (ADR 0130). */
export const BUILDING_ACTIVITY = "Canvas is building…"

/** What a thread this device holds nothing of says while its first read is out (ADR 0084). */
export const LOADING_ACTIVITY = "Loading the thread…"

/**
 * What a turn is doing, as its own line words it: the wait words while a prompt holds it, else the
 * activity its words come from — and nothing once it has stopped working. One rule, because a bar
 * over the thread says the same words the reply's foot says (ADR 0196).
 */
export function replyActivity(message: Message) {
  if (message.status !== "streaming") return undefined
  return describeActivity(message)
}

/** One line saying what the bot is doing right now. */
export function describeActivity(message: Message) {
  if (message.clarify && !message.clarify.resolved) return WAITING_FOR_ANSWER
  if (message.approval && !message.approval.resolved) return WAITING_FOR_APPROVAL
  const tool = message.tools?.findLast((t) => t.status === "running")
  if (tool) return `${activityOf(tool)}…`
  if (message.statusText) return message.statusText
  // A turn that has written nothing — its first word, or the next one after a tool round — is still
  // working out what to say, so it is not writing yet.
  if (!message.content) return THINKING_ACTIVITY
  const last = message.tools?.at(-1)
  if (last && (last.contentOffset ?? 0) >= message.content.length) return THINKING_ACTIVITY
  return WRITING_ACTIVITY
}
