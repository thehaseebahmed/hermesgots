/**
 * The coding choice the account remembers: the last project a session was started in on a bot, and
 * that project's last set of repositories. Two kinds of record in one `code` document, so each merges
 * at its own clock and a record a build doesn't know — a coding setting added later — is a record it
 * leaves where it lies rather than a field a write erases.
 *
 * A record is keyed by the bot it belongs to (`project:<bot>`), and a project's repositories by both
 * the bot and the project (`repos:<bot>/<project>`): two bots are two starts, and two projects of one
 * bot are two selections. The keys are strings in a document other devices read, so nothing here is
 * Dexie's business — `code-choice-store.ts` keeps the rows, and `scripts/test-code-choice.mjs` runs
 * these rules with no database at all.
 *
 * A remembered repository is a folder path, which is the one string the app and the host both name a
 * repository by. Nothing here checks one against a project: the project is read where the screen
 * opens, and `reposFor` narrows the remembered set to what it has now, so a repository the project
 * lost can never be resurrected by a stale record.
 */
import type { Doc } from "@/lib/merge"

/** `project:<bot>`: the project a session was last started in on that bot. */
export function projectRecordKey(botId: string) {
  return `project:${botId}`
}

/** `repos:<bot>/<project>`: that project's last set of repositories, on that bot. */
export function reposRecordKey(botId: string, projectId: string) {
  return `repos:${botId}/${projectId}`
}

/**
 * One choice as this device holds it: the record's key its id, the clock it was written at, and the
 * one field its kind is known by. `projectId` and `paths` are never both on one row, and a row that
 * carries neither — a record a later build wrote for a kind this one doesn't know — is left out of
 * the document this device carries and left where it lies.
 */
export interface CodeChoiceRow {
  id: string
  at: number
  projectId?: string
  paths?: string[]
}

/** What one record of the document holds, by the kind its key names. */
export type CodeChoiceValue = { projectId: string } | { paths: string[] }

/** This device's rows as the document carries them: one record each, at its row's own clock. */
export function localChoices(rows: CodeChoiceRow[]): Doc<CodeChoiceValue> {
  const doc: Doc<CodeChoiceValue> = {}
  for (const { id, at, projectId, paths } of rows) {
    if (projectId !== undefined) doc[id] = { at, value: { projectId } }
    else if (paths) doc[id] = { at, value: { paths } }
  }
  return doc
}

/**
 * The project a bot's next session opens on: the last one started there, where `usable` says the bot
 * still has it and it can take a session. A project the bot has lost — deleted, archived, or left
 * without a repository — is no opening pick, and neither is another bot's.
 */
export function rememberedProject(
  rows: CodeChoiceRow[],
  botId: string,
  usable: (projectId: string) => boolean = () => true,
): string | undefined {
  const projectId = rows.find((row) => row.id === projectRecordKey(botId))?.projectId
  return projectId && usable(projectId) ? projectId : undefined
}

/**
 * The repositories a project's next session opens on: the remembered paths the project still has, in
 * the project's own order, and every one it has where nothing usable is remembered — a first visit,
 * or a project whose remembered repositories have all been removed since.
 */
export function reposFor(
  rows: CodeChoiceRow[],
  botId: string,
  projectId: string,
  available: readonly string[],
): string[] {
  const remembered = rows.find((row) => row.id === reposRecordKey(botId, projectId))?.paths
  const kept = remembered ? available.filter((path) => remembered.includes(path)) : []
  return kept.length ? kept : [...available]
}
