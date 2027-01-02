/**
 * A routine's message: the bot spoke while working, rather than in a turn of this chat.
 *
 * A plugin older than ADR 0210 wrote an answer into a chat as an assistant row carrying
 * `display_kind` (ADR 0081). Those rows are still in hosts' transcripts and in
 * chats this device synced, so the mark stays and both folds read it from here — the current chat's
 * (`history.ts`) and the new thread's (`chat-next/fold.ts`) — and a routine's answer draws as a
 * message of the bot's own on either screen rather than folding into the reply above it.
 *
 * Hermes also writes a routine's local delivery into the profile's Bot Chat as a user note with its
 * `Cronjob Response:` wrapper: `role: "user"`, `display_kind: "internal_notification"`. The app
 * matches that wrapper here and strips it, so the same line names the routine and opens its run.
 *
 * A plugin on ADR 0276 writes one again: a delivery lands in the chat the routine names — its main
 * chat by default — and pushes a notification about the run. `isRoutineRow` is what draws it as the
 * bot's own message with the routine line above it.
 *
 * Import-free on purpose: the unit tier loads this file under `node --experimental-strip-types`.
 */
export const ROUTINE_KIND = "routine_message"

/** Whether this transcript row is a routine's own message rather than part of a reply. */
export const isRoutineRow = (row: { display_kind?: string | null }) =>
  row.display_kind === ROUTINE_KIND

/**
 * Hermes's framing for a routine delivery, the same pair the plugin strips (`platform_gots.py`).
 * The header names the routine and its job; the footer is Hermes's stop prompt.
 */
const HEADER =
  /^Cronjob Response:[ \t]*(?<name>[^\n]*)\n\(job_id:[ \t]*(?<job>[^)\n]*)\)\n-{3,}\n\n/
const FOOTER =
  /\n\nTo stop or manage this job, send me a new message \(e\.g\. "stop reminder [^\n]*"\)\.\s*$/

export interface RoutineNote {
  /** The routine's name from the wrapper header, where the host wrote one. */
  name?: string
  /** The cron job's id from the wrapper header, where the host wrote one. */
  jobId?: string
  /** The routine's words with the wrapper header and footer removed. */
  text: string
}

/** The routine note a wrapped delivery holds, or undefined when the text is not wrapped. */
export function routineNoteOf(content: string): RoutineNote | undefined {
  const header = HEADER.exec(content)
  if (!header) return undefined
  const name = (header.groups?.name ?? "").trim() || undefined
  const jobId = (header.groups?.job ?? "").trim() || undefined
  const text = content.slice(header[0].length).replace(FOOTER, "").trim()
  return { ...(name ? { name } : {}), ...(jobId ? { jobId } : {}), text }
}

/** A routine's words in Hermes's framing, so a log names the routine above them without asking a host. */
export const wrapRoutineNote = ({ name, jobId, text }: Required<RoutineNote>) =>
  `Cronjob Response: ${name}\n(job_id: ${jobId})\n---\n\n${text}`

/**
 * A routine row's note: a marked `routine_message` row (ADR 0081) or a user row Hermes wrote with
 * its cron wrapper. A plain user or assistant row is no routine note.
 */
export function routineOfRow(row: {
  role?: string
  content: string
  display_kind?: string | null
}): RoutineNote | undefined {
  const wrapped = routineNoteOf(row.content)
  if (isRoutineRow(row)) {
    return wrapped ?? { text: row.content }
  }
  if (row.role !== "user") return undefined
  return wrapped
}

const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "short" })
const DATE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" })

const startOf = (at: number) => {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * When a routine ran, as the line beside its name says it: `7:00` today, `Mon 7:00` earlier this
 * week, `3 Dec, 7:00` older. The clock and date use the device's own format.
 */
export function routineWhen(at: number, now: number): string {
  const diff = Math.round((startOf(now) - startOf(at)) / 86_400_000)
  const clock = CLOCK.format(at)
  if (diff === 0) return clock
  if (diff > 0 && diff < 7) return `${WEEKDAY.format(at)} ${clock}`
  return `${DATE.format(at)}, ${clock}`
}

export interface RoutineRunTime {
  id: string
  session?: string
  /** When the run started, in ms. */
  at: number
}

/**
 * The run a routine note belongs to: the newest run of its job that started at or before the note
 * landed. Undefined when the ledger holds no such run.
 */
export function routineRunFor<T extends RoutineRunTime>(
  runs: readonly T[],
  at: number,
): T | undefined {
  let best: T | undefined
  for (const run of runs) {
    if (run.at > at) continue
    if (!best || run.at > best.at) best = run
  }
  return best
}

/** The id a run's address carries: its session id where the host names one, else its execution id. */
export const routineRunAddress = (run: Pick<RoutineRunTime, "id" | "session">) =>
  run.session ?? run.id
