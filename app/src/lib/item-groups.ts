import type { SessionState } from "./session-work.ts"

/** What an item needs, which puts it ahead of the dated groups (or, closed, after them). */
export type ItemNeed = "waiting" | "working" | "closed" | undefined

const LABELS = {
  waiting: "Waiting on you",
  working: "Working",
  today: "Today",
  yesterday: "Yesterday",
  week: "This week",
  earlier: "Earlier",
  closed: "Closed",
} as const

export type ItemGroupKey = keyof typeof LABELS

const DAY_MS = 86_400_000

/**
 * The groups in `labels`' order with the empty ones dropped; each group's members in `order`'s
 * sequence when a list brings one. The dated lists and a session list's sections are this fold over
 * their own vocabulary, so the anatomy (fixed order, empties gone) lives once.
 */
function groupsOf<T, K extends ItemGroupKey | SessionSectionKey>(
  items: T[],
  labels: Record<K, string>,
  keyOf: (item: T) => K,
  order?: (a: T, b: T) => number,
  folded?: (key: K) => boolean,
) {
  const placed = items.map((item) => ({ item, key: keyOf(item) }))
  return (Object.keys(labels) as K[])
    .map((key): ListGroup<T> => {
      const members = placed.filter((p) => p.key === key).map((p) => p.item)
      return {
        key,
        label: labels[key],
        items: order ? members.sort(order) : members,
        ...(folded?.(key) ? { folded: true } : {}),
      }
    })
    .filter((group) => group.items.length)
}

/** Which of a vocabulary's groups a reader opens by asking: the ones a list is done with. */
const DONE_FOLDED = (key: string) => key === "closed"

/**
 * The groups the dated lists (Meetings, Research) share: Waiting on you, Working, then the rest
 * by Today, Yesterday, This week and Earlier, and Closed last. Empty groups are left out.
 */
export function itemGroups<T>(
  items: T[],
  need: (item: T) => ItemNeed,
  at: (item: T) => number,
  now: number,
) {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  const today = day.getTime()
  const of = (item: T): ItemGroupKey => {
    const n = need(item)
    if (n) return n
    const when = at(item)
    if (when >= today) return "today"
    if (when >= today - DAY_MS) return "yesterday"
    if (when >= today - 6 * DAY_MS) return "week"
    return "earlier"
  }
  return groupsOf(items, LABELS, of, undefined, DONE_FOLDED)
}

/**
 * The sections a session list folds its rows into, and the words it wears. _Waiting for input_ is the
 * sidebar's own phrase for a session that needs the reader (`conversation-list.tsx`), so one state is
 * read by one word wherever it is drawn; _Ready_ is the pull request's own claim, a session finished
 * and left for its review and merge; _Closed_ is the only section that starts folded.
 */
const SECTION_LABELS = {
  pinned: "Pinned",
  waiting: "Waiting for input",
  ready: "Ready",
  running: "Running",
  idle: "Idle",
  closed: "Closed",
} as const

export type SessionSectionKey = keyof typeof SECTION_LABELS

/**
 * The order a list of chats and sessions stands in, top first: what the reader pinned, what waits on
 * them, what a green pull request left for them, what runs, and what rests. A flat list reads it as
 * a rank (one band above the next, each by its own clock); a sectioned list reads it as sections,
 * which is why the ladder lives beside the labels rather than in either list.
 */
export const BAND_ORDER = ["pinned", "waiting", "ready", "running", "idle"] as const

export type ListBand = (typeof BAND_ORDER)[number]

/** A band's place in the ladder: the smaller the number, the higher the row. */
export function bandRank(band: ListBand): number {
  return BAND_ORDER.indexOf(band)
}

/**
 * The band a session's state gives it. Code's list names the run's band Running rather than Working,
 * since that is the word a reader sees, and a closed session is no band of an open list.
 */
export function sessionBand(state: SessionState): ListBand {
  if (state === "working") return "running"
  if (state === "resolved" || state === "archived") return "idle"
  return state
}

/**
 * Code's list: the five sections an open session can be drawn under. A resolved session is the
 * Resolved pill's and an archived one is its project's, so neither draws a section here — the pill
 * that names it is the whole list, unheaded (ADR 0202).
 */
export const CODE_SECTIONS: readonly SessionSectionKey[] = [
  "pinned",
  "waiting",
  "ready",
  "running",
  "idle",
]

/** A project's Sessions tab: Code's five, then Closed holding resolved and archived. */
export const PROJECT_SECTIONS: readonly SessionSectionKey[] = [...CODE_SECTIONS, "closed"]

/**
 * Which section a session's own state puts it in: the claim that won names it, with the two put-away
 * states sharing Closed and a run in flight reading Running rather than Working, the word every other
 * surface says it in.
 */
export function sessionSectionOf(state: SessionState): Exclude<SessionSectionKey, "pinned"> {
  if (state === "working") return "running"
  if (state === "resolved" || state === "archived") return "closed"
  return state
}

/**
 * A session list's sections: the rows the reader pinned lifted into a band above them (ADR 0103),
 * then each row under the section its state gives it, in the order `sections` names, empty ones
 * dropped and Closed folded. Each section keeps the order its rows arrived in, so the list's own
 * ranking is read inside a section and never across one.
 *
 * `closedOf` says a row is put away whatever its state claims — an archived one, or one resolved
 * while its run still shows as working (`closedSession` reads both out of the record) — since a run
 * that is somehow still in flight outranks Closed in `sessionState`, and Archived is a mark the
 * state never sees.
 */
export function sessionSections<T>(
  rows: T[],
  sections: readonly SessionSectionKey[],
  stateOf: (row: T) => SessionState,
  pinnedOf: (row: T) => boolean,
  closedOf?: (row: T) => boolean,
): ListGroup<T>[] {
  const held = rows.filter(pinnedOf)
  const rest = rows.filter((row) => !pinnedOf(row))
  const labels = Object.fromEntries(sections.map((key) => [key, SECTION_LABELS[key]])) as Record<
    SessionSectionKey,
    string
  >
  const sectionOf = (row: T) => (closedOf?.(row) ? "closed" : sessionSectionOf(stateOf(row)))
  const groups = groupsOf(rest, labels, sectionOf, undefined, DONE_FOLDED)
  return held.length
    ? [{ key: "pinned", label: SECTION_LABELS.pinned, items: held }, ...groups]
    : groups
}

export interface ListGroup<T = unknown> {
  /**
   * What the group is, where the list's vocabulary says: a dated group, a session list's section, a
   * list's pins or its archived band. A list that words one group of its own names no key, since
   * nothing narrows or folds by it.
   */
  key?: ItemGroupKey | SessionSectionKey | "archived"
  label: string
  items: T[]
  /** Drawn closed until the reader asks: what a list is done with, or put out of the way. */
  folded?: boolean
}
