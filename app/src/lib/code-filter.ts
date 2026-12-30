/**
 * What each pill of the Code list keeps. A resolved session is put away: it shows only under the
 * Resolved pill, and no other pill, All included, draws it. An archived session — and a legacy
 * discarded one, which reads as archived (ADR 0235) — is kept by no pill at all: its project's
 * Sessions tab is the only way back to it (ADR 0202).
 */

/** The pills Code wears, which are the filters that are not a project's chip. */
export type CodePill = "all" | "afk" | "resolved"

export type CodeFilter = CodePill | { project: string }

interface Closable {
  afk?: boolean
  resolvedAt?: number
  /** The reader's archive: one mark for a chat and a session alike (ADR 0235). */
  archived?: boolean
  /** The mark a session was put away with before the archive had that name; read as archived. */
  discardedAt?: number
}

/** How a session was put away, the archive winning as it does in `sessionState`. */
export function closedAs(c: Closable): "resolved" | "archived" | undefined {
  if (c.archived || c.discardedAt) return "archived"
  if (c.resolvedAt) return "resolved"
  return undefined
}

/** Whether `filter` keeps the session, which belongs to the project `key`. */
export function keeps(filter: CodeFilter, row: { c: Closable; key: string }): boolean {
  const closed = closedAs(row.c)
  if (closed === "archived") return false
  if (filter === "resolved") return closed === "resolved"
  if (closed) return false
  if (filter === "all") return true
  if (filter === "afk") return Boolean(row.c.afk)
  return row.key === filter.project
}

/** The sentence for a pill that keeps nothing. */
export function emptyLine(filter: CodeFilter): string {
  if (filter === "afk") return "No AFK sessions."
  if (filter === "resolved") return "No resolved sessions."
  if (filter === "all") return "No open sessions."
  return "No sessions match."
}
