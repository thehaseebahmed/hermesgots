/** Calendar days, for the words a row or a card puts a moment in. Import-free, for the unit tests. */

export const DAY_MS = 86_400_000

/** Midnight of a moment's calendar day. */
export function startOfDay(at: number) {
  const day = new Date(at)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

/** Whole days between two moments' calendar days. */
export function daysBefore(at: number, now: number) {
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(at)) / DAY_MS))
}
