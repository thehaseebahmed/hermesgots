/**
 * The queue Hermes itself keeps for a session, as the chat draws it: the inputs still in line, and
 * the turn a restart lost out from under them.
 *
 * Hermes admits every prompt to a session's own FIFO rather than refusing it while a turn runs, and
 * a turn whose owner restarted mid-execution is fenced `unknown` — nothing behind it runs until it
 * is acknowledged (the TUI's `/discard`). So a chat can sit holding a message that will never start,
 * which is what the card says out loud, with the one control that clears it.
 */
import { oneLine } from "@/lib/words"

/** One input the host holds for a session: the words its sender typed. */
export interface PendingInput {
  id: string
  text: string
}

export interface PendingQueue {
  items: PendingInput[]
  /** The row the host can't say finished, and the one that holds everything behind it. */
  lost: string | null
  /** The host is executing a turn for this session: a thread captured empty is being filled. */
  running: boolean
}

/** A row of the card: what the host holds, and whether it is the lost turn or waiting behind it. */
export interface PendingRow {
  id: string
  text: string
  lost: boolean
}

/** How much of a held message a row draws: enough to know which one it is. */
export const ROW_TEXT_CHARS = 200
export const EMPTY_TEXT = "An empty message"

/**
 * What the card draws, or undefined while nothing is held: a queue still moving draws nothing, since
 * its messages are already in the thread waiting their turn. The host names the row that holds the
 * queue, and that name decides which row reads as lost — a later `unknown` waits its turn behind it.
 */
export function pausedQueue(queue: PendingQueue | undefined) {
  if (!queue?.lost) return undefined
  return {
    lost: queue.lost,
    rows: queue.items.map(
      (item): PendingRow => ({ id: item.id, text: item.text, lost: item.id === queue.lost }),
    ),
  }
}

/** The words a held message draws: its own line, or that it has none to draw. */
export function rowLine(text: string) {
  return oneLine(text, ROW_TEXT_CHARS) ?? EMPTY_TEXT
}
