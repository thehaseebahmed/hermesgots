/**
 * A session read once, drawn by the normal thread log: a routine's run is a session Hermes wrote
 * that this device holds no conversation row for, so the thread view builds its snapshot here.
 */
import type { ChatSnapshot } from "./driver"
import type { Row } from "./fold"
import { initial, reduce, threadTurns } from "./state"

/** The snapshot the thread log draws for rows read once, with nothing running and nothing to send. */
export function readOnlySnapshot(rows: Row[]): ChatSnapshot {
  const thread = reduce(initial, { type: "transcript", rows, final: true })
  return {
    thread,
    turns: threadTurns(thread),
    busy: false,
    working: false,
    older: false,
    stopped: new Set<number>(),
    origin: 0,
    away: false,
    noMain: false,
    hasCopy: false,
    answers: [],
  }
}
