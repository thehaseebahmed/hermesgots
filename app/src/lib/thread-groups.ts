/**
 * A bot's threads as the profile draws them: the rows under the head of the time they moved, Today,
 * Yesterday, This Week, This Month, then the month's own name for an earlier month of this year, and
 * the year alone for anything older.
 *
 * A row is dated by the clock the list is ordered by — `latest`, the newest message of either role,
 * or the bot's own arrival where the reader's tail was not read (`at`), which is what
 * `chat-list.ts` orders by too — and the heads run newest first, whatever order the rows arrive in,
 * so a head is never lifted above a newer one by a pinned row or by the caller's order.
 *
 * A day's boundary is a calendar day's own midnight rather than a fixed span of 24 hours: a day the
 * clocks shift is 23 or 25 hours long, and a row at half past midnight yesterday is yesterday
 * whatever the day was.
 *
 * The reader's archived threads are no part of it: archiving is the act that put the row away, and
 * only the chat list's Archived pill is its way back. A group keeps the order its rows arrived in,
 * and a group with nothing in it is never drawn.
 */
import { keptBy, type ChatListRow } from "./chat-list.ts"

/** The group a row's clock puts it in, as the words that head it. */
export interface ThreadGroup<T> {
  label: string
  items: T[]
}

/** What a thread row needs to be grouped: its clocks, and the mark that puts it out of this tab. */
export type ThreadStanding = Pick<ChatListRow, "at" | "latest" | "archived">

const MONTH = new Intl.DateTimeFormat("en", { month: "long" })

/** The first instant of the day `back` days before `now`, by the device's own calendar. */
function dayStart(now: number, back: number): number {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - back)
  return date.getTime()
}

/**
 * The rows grouped by when they moved, newest head first. A head's place is its newest row's clock,
 * so the order cannot depend on the caller's order and a pinned old row cannot lift March over Today.
 * Nothing is re-ordered inside a head: the list's own ranking stands where it stood.
 */
export function threadGroups<T extends ThreadStanding>(
  rows: readonly T[],
  now: number,
): ThreadGroup<T>[] {
  const today = dayStart(now, 0)
  const yesterday = dayStart(now, 1)
  const week = dayStart(now, 6)
  const month = new Date(today).getMonth()
  const year = new Date(today).getFullYear()
  // The list's own word for a pill that keeps unarchived rows: the archive mark is answered by the
  // one rule every list reads, so this tab cannot disagree with the Archived pill.
  const kept = rows.filter((row) => keptBy("all", row))
  const groups: { group: ThreadGroup<T>; newest: number }[] = []
  const byLabel = new Map<string, { group: ThreadGroup<T>; newest: number }>()
  for (const row of kept) {
    const when = row.latest ?? row.at
    const label = labelOf(when, { today, yesterday, week, month, year })
    let held = byLabel.get(label)
    if (!held) {
      held = { group: { label, items: [] }, newest: when }
      byLabel.set(label, held)
      groups.push(held)
    }
    held.group.items.push(row)
    held.newest = Math.max(held.newest, when)
  }
  groups.sort((a, b) => b.newest - a.newest)
  return groups.map((held) => held.group)
}

/** The one head a moment's row stands under, from the midnights the tab is drawn against. */
function labelOf(
  at: number,
  now: { today: number; yesterday: number; week: number; month: number; year: number },
): string {
  if (at >= now.today) return LABELS.today
  if (at >= now.yesterday) return LABELS.yesterday
  if (at >= now.week) return LABELS.week
  const date = new Date(at)
  if (date.getFullYear() === now.year) {
    if (date.getMonth() === now.month) return LABELS.month
    return MONTH.format(date)
  }
  return String(date.getFullYear())
}

const LABELS = {
  today: "Today",
  yesterday: "Yesterday",
  week: "This Week",
  month: "This Month",
} as const
