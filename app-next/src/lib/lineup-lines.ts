/** The line each place wears in Lineup's sidebar, rail and dock: every bot's, added up. */
import { NO_LINES, type PlaceLine } from "@/components/menu-data"
import type { HubPlaceId } from "@/lib/place-order"
import type { Thread } from "@/components/threads-data"
import { isFailing, isPaused, routinesOf } from "@/lib/routine-plan"

/**
 * `today` says the places stand over Today, which lists every thread that waits, so their lines leave
 * the waits to it. A bot's main chat is in no list there, so Bots keeps saying its own.
 */
export function lineupLines(
  rows: Thread[],
  mains: Thread[],
  jobs: Map<string, unknown[]>,
  today = false,
): Record<HubPlaceId, PlaceLine> {
  const lineOf = (of: Thread[], listed = today): PlaceLine => {
    const live = of.filter((r) => !r.archived && r.state !== "resolved")
    const waits = live.filter((r) => r.state === "waiting").length
    if (waits && !listed)
      return { line: `${waits} ${waits === 1 ? "needs" : "need"} you`, tone: "info", dot: true }
    const unread = live.filter((r) => r.unread && r.state !== "waiting").length
    return unread ? { line: `${unread} unread`, tone: "info", dot: true } : { line: "" }
  }
  const failing = [...jobs.values()]
    .flatMap((mine) => routinesOf({ jobs: mine }))
    .filter((r) => isFailing(r) && !isPaused(r)).length
  // A bot's row can stand for one of its chats, and that chat is a row of Threads as well: it is
  // counted once, under the list that holds it, so Bots never says the same news twice.
  const standing = mains.filter((one) => !rows.some((row) => row.id === one.id))
  return {
    ...NO_LINES,
    chat: { ...lineOf(standing, false), name: "Bots" },
    threads: lineOf(rows.filter((r) => r.kind === "chat")),
    code: lineOf(rows.filter((r) => r.kind === "session")),
    rooms: lineOf(rows.filter((r) => r.kind === "room")),
    routines: failing ? { line: `${failing} failing`, tone: "danger" } : { line: "" },
  }
}
