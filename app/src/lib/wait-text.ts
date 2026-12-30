/**
 * What a wait says, in the app's words: one sentence for a question, an approval, a plan the host
 * has ready, or a run that stalled with its reason.
 *
 * It is a module of its own because two screens ask the same question of two places. The Sidebar,
 * Threads and Projects read the reason their bot's server reports through `live-runs.ts` — which
 * polls, and so pulls React and the device database with it — while the Code board reads it through
 * `session-work.ts`, a pure rule a unit test runs with no DOM, no database and no React. The sentence
 * cannot live behind the poll, and a second copy of it would drift from this one.
 */

/** Why a session waits on the reader. */
export type WaitingReason =
  | { kind: "question"; count: number }
  | { kind: "approval"; command?: string }
  | { kind: "plan" }
  | { kind: "stalled"; reason: string }

/** A wait's one sentence, as every list that draws a waiting row says it. */
export function reasonText(reason: WaitingReason) {
  if (reason.kind === "question")
    return reason.count > 1 ? `${reason.count} questions to answer` : "Awaiting your answer"
  if (reason.kind === "approval") {
    const command = reason.command?.split("\n")[0].trim()
    return command ? `Approve ${command}` : "Needs approval to run a command"
  }
  if (reason.kind === "stalled") return reason.reason
  if (reason.kind === "plan") return "Plan ready for review"
  return "Needs you"
}

/** What a row says of a prompt nobody answered in time: its command was blocked, or the bot chose. */
export const RAN_OUT_TEXT = { approval: "Timed out", question: "Went ahead without you" } as const

const MINUTE = 60_000
const UNITS = [
  { ms: 24 * 60 * MINUTE, word: "d" },
  { ms: 60 * MINUTE, word: "h" },
  { ms: MINUTE, word: "m" },
]

/** A prompt's time left as a row prints it (`4m left`), and how long that stays true, in ms. */
export function timeLeft(ms: number): { words: string; next?: number } {
  const unit = UNITS.find((one) => ms >= one.ms)
  if (!unit) return { words: "<1m left" }
  return { words: `${Math.floor(ms / unit.ms)}${unit.word} left`, next: (ms % unit.ms) + 1 }
}
