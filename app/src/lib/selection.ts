/**
 * A selection over a list's rows, as one rule: what each kind of row is, which verbs a row can take
 * at all, and which verbs a whole selection shares.
 *
 * **A verb is offered iff every picked row takes it.** That is the whole of the rule: a selection
 * mixing a chat with a code session offers Archive and Delete and greys Resolve out, because a chat
 * is never resolved; one put-away row greys out everything but Delete. The list of verbs is fixed
 * and small, so the bar can draw all three and let this rule say which stand live — a screen never
 * decides for itself what a selection can do, which is what keeps three lists answering one way.
 *
 * Pure: it reads a row's own record and nothing else, so the unit tier runs it as a rule
 * (`scripts/test-selection.mjs`) and the bar, the three list screens and the batch share one answer.
 */
import { closedAs } from "./code-filter.ts"
import type { Conversation } from "./db.ts"

/** What one picked row is, which is what decides the verbs it takes. */
export type SelectKind = "room" | "chat" | "session"

/** The verbs a selection offers, in the order the bar draws them. */
export type BulkVerb = "archive" | "resolve" | "delete"

/** Every verb, in the bar's order. */
export const BULK_VERBS: readonly BulkVerb[] = ["archive", "resolve", "delete"]

/** The least a row must say to be picked: what it is, and whether it is already put away. */
export interface Selectable {
  kind: SelectKind
  /** Archived by the reader — a chat's, a room's and a session's one mark (ADR 0235). */
  archived?: boolean
  /** Resolved: a code session put away as done. */
  resolved?: boolean
}

/** What kind of row a conversation is, read off its own record: a room, a code session, else a chat. */
export function kindOf(c: Pick<Conversation, "room" | "projectId">): SelectKind {
  if (c.room) return "room"
  if (c.projectId) return "session"
  return "chat"
}

/** A conversation, as the selection reads it: what it is and whether it is already put away. */
export function selectableOf(c: Conversation): Selectable {
  const closed = closedAs(c)
  return {
    kind: kindOf(c),
    archived: closed === "archived",
    resolved: closed === "resolved",
  }
}

/**
 * Whether this verb is one this row can take at all. Delete always is — nothing is left standing
 * that cannot be taken away. Archive needs a row still standing: a put-away row has no archive left
 * to make, and this app offers no Unarchive from a selection. Resolve is a code session's own, and
 * only while it has not been resolved already.
 */
export function appliesTo(verb: BulkVerb, row: Selectable): boolean {
  if (verb === "delete") return true
  if (row.archived) return false
  if (verb === "archive") return true
  return row.kind === "session" && !row.resolved
}

/** The verbs a whole selection shares, in the bar's order; none at all for nothing picked. */
export function sharedVerbs(rows: readonly Selectable[]): BulkVerb[] {
  if (!rows.length) return []
  return BULK_VERBS.filter((verb) => rows.every((row) => appliesTo(verb, row)))
}

/** What one verb says it does. */
export const VERB_LABEL: Record<BulkVerb, string> = {
  archive: "Archive",
  resolve: "Resolve",
  delete: "Delete",
}

/** How a selection's size is said, beside the way out. */
export function selectionWords(count: number): string {
  return `${count} selected`
}

/**
 * What each kind of row is called, one and many, in the order a selection names them: the tree's own
 * order — rooms, chats, sessions — so a question about a mixed pick reads in the order Home draws it.
 */
const KIND_NOUN: Record<SelectKind, readonly [string, string]> = {
  room: ["room", "rooms"],
  chat: ["chat", "chats"],
  session: ["session", "sessions"],
}

const KIND_ORDER: readonly SelectKind[] = ["room", "chat", "session"]

/** One kind's count as its words, in the number that count wants. */
function spoken(kind: SelectKind, count: number): string {
  const [one, many] = KIND_NOUN[kind]
  return `${count} ${count === 1 ? one : many}`
}

/**
 * A whole selection, as the words a question about it can be asked in: `3 chats and 1 session`, in the
 * tree's own order. A count only where that kind is picked at all, and nothing at all where nothing is.
 */
export function selectionNouns(rows: readonly Selectable[]): string {
  const counts = new Map<SelectKind, number>()
  for (const row of rows) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1)
  const said = KIND_ORDER.filter((kind) => counts.has(kind)).map((kind) =>
    spoken(kind, counts.get(kind) ?? 0),
  )
  if (said.length < 2) return said.join("")
  return `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]}`
}
