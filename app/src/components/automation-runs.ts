/** How a run and its steps read: states, times and which round or item. */
import { asText, type RunRow, type RunStep, type Step } from "@/lib/automation-plan"

export const entriesOf = (steps: RunStep[] | undefined, id: string) =>
  steps?.filter((s) => s.step_id === id) ?? []

export function tookWords({
  started_at,
  ended_at,
}: {
  started_at: number
  ended_at: number | null
}) {
  if (ended_at === null) return ""
  const seconds = Math.round((ended_at - started_at) / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

const date = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

export const dateWords = (at: number) => date.format(at)

export const setOffWords = (run: RunRow) =>
  run.set_off === "clock" ? "Run by the timer" : "Run by hand"

export function stateWords(run: RunRow) {
  if (run.state === "running") return "Running"
  const after = { done: "Finished in", failed: "Failed after", stopped: "Stopped after" }
  return `${after[run.state]} ${tookWords(run)}`
}

const itemsWords = (count: number) => (count === 1 ? "1 item" : `${count} items`)

/** How far a step that ran more than once, or goes through a list, has got. */
export function timesWords(step: Step, entries: RunStep[]) {
  const last = entries.at(-1)
  if (!last) return ""
  // A finished For each returns one result for each item it went through.
  if (step.kind === "each" && Array.isArray(last.result)) return itemsWords(last.result.length)
  if (last.item !== undefined) return itemsWords(entries.length)
  return last.round > 1 ? `Round ${last.round}` : tookWords(last)
}

/** A result on one line, for a row. */
export const resultLine = (result: unknown) =>
  result === null ? "" : asText(result).replace(/\s+/g, " ").slice(0, 120)
