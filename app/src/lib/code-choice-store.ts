/**
 * The remembered choice on this device: `code-choice.ts`'s records in the `codeChoices` store, and
 * the write a session's start makes of them. Kept apart from the rules the way the prompt library's
 * store is, so those run in a unit test with no database.
 */
import { useLiveQuery } from "dexie-react-hooks"

import { projectRecordKey, reposRecordKey, type CodeChoiceRow } from "@/lib/code-choice"
import { db } from "@/lib/db"

/** The rows as this device holds them: what the start screen reads as it opens. */
export function readChoices(): Promise<CodeChoiceRow[]> {
  return db.codeChoices.toArray()
}

/** The rows as a live read: a choice another device's document brought in opens the screen too. */
export function useChoices(): CodeChoiceRow[] | undefined {
  return useLiveQuery(() => readChoices(), [])
}

/**
 * Writes a start's choice: the bot's project and that project's repositories, both at one clock. A
 * start is what moves them — a tap, or leaving the screen with a pick, writes nothing.
 *
 * The clock is moved past the row it replaces, as a prompt edit's is, since two starts inside one
 * millisecond would otherwise wear the same `at` and the merge would keep whichever arrived first.
 * No pass is asked for here: the start writes the session's conversation row, which moves the
 * fingerprint the watcher debounces, and the `code` document goes up with that pass. A deployment
 * that doesn't know the document notes the refusal and the choice stands on this device either way.
 */
export async function rememberStart(botId: string, projectId: string, paths: string[]) {
  const keys = [projectRecordKey(botId), reposRecordKey(botId, projectId)] as const
  await db.transaction("rw", db.codeChoices, async () => {
    const previous = await db.codeChoices.bulkGet([...keys])
    const at = Math.max(Date.now(), ...previous.map((row) => (row?.at ?? 0) + 1))
    await db.codeChoices.put({ id: keys[0], at, projectId })
    await db.codeChoices.put({ id: keys[1], at, paths })
  })
}
