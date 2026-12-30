/**
 * Which records a chat-list merge writes now, and in what order.
 *
 * The records are applied newest first, and a code session older than the month is not written at all
 * until the reader asks for it — a device that has just arrived is not one that wants a year of rows.
 * The list a reader opens first is theirs, so a plain chat is never held; a deletion never is either,
 * or a session deleted elsewhere would stand here for ever.
 *
 * Kept free of runtime imports so `scripts/test-sync-window.mjs` runs it under plain node, like
 * `history-window.ts`.
 */
import type { Conversation } from "./db.ts"
import type { Entry } from "./merge.ts"

/** How far back a code session is written onto a device without the reader asking for it. */
export const SESSION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/**
 * The fields this rule reads, taken from the row rather than typed out beside it, so a field renamed
 * on the row is a compile error here rather than a rule that quietly stops holding anything. A room's
 * marks sit nested in a record of their own, which is why no room is ever held.
 */
export type SyncedFields = Partial<
  Pick<Conversation, "projectId" | "pinned" | "updatedAt" | "createdAt">
>

/**
 * Why `updatedAt` leads `createdAt`: a session begun years ago and worked in this morning is a recent
 * one. `at`, the record's change clock, is the last resort — all a deletion names.
 */
export function activityOf(entry: Entry<SyncedFields>): number {
  return entry.value?.updatedAt ?? entry.value?.createdAt ?? entry.at
}

/**
 * A record this device already holds is applied rather than held: its update is cheaper than its
 * absence, and a session the reader has met here is one their own list already draws.
 */
export function heldBack(
  id: string,
  entry: Entry<SyncedFields>,
  { now, open, known }: { now: number; open: boolean; known?: Set<string> },
): boolean {
  if (open || entry.deleted || !entry.value?.projectId) return false
  if (entry.value.pinned || known?.has(id)) return false
  return now - activityOf(entry) >= SESSION_WINDOW_MS
}

/** What the merge applies, newest first, and how many records it leaves for the press. */
export function pullWindow<T extends SyncedFields>(
  pull: [string, Entry<T>][],
  { now, open, known }: { now: number; open: boolean; known?: Set<string> },
): { apply: [string, Entry<T>][]; held: number } {
  const ordered = [...pull].sort(
    ([leftId, left], [rightId, right]) =>
      // By the id's own characters, not a locale's collation: the order two devices write one list in
      // is a fact about the ids, and a language's rules would make it a fact about the device.
      activityOf(right) - activityOf(left) || (leftId < rightId ? -1 : leftId > rightId ? 1 : 0),
  )
  let held = 0
  const apply = ordered.filter(([id, entry]) => {
    if (!heldBack(id, entry, { now, open, known })) return true
    held += 1
    return false
  })
  return { apply, held }
}
