/**
 * A bot's routines as its profile draws them: under the head of how often they run — Daily, Weekly,
 * Monthly, then Custom for a schedule none of those three names — and A to Z inside each head.
 *
 * "Daily" is a schedule that runs once a day or more often, "Weekly" one that runs a whole number of
 * weeks apart or on named weekdays, and "Monthly" one that runs on a day of the month. Everything
 * else is Custom: a one-shot, a yearly date, an interval of two days, thirty-six hours or two
 * months, or a stored display no expression here can read. Those are the shapes Hermes stores
 * (`interval`, `cron`, `once`), and an interval with no honest name among the first three is not made
 * to wear one.
 */
import { readSchedule, type CronSchedule } from "./schedule.ts"

/** What a head needs of a routine: its name and its schedule. */
export interface GroupedRoutine {
  title: string
  schedule: CronSchedule
}

export type RoutineGroupKey = "daily" | "weekly" | "monthly" | "custom"

/** The heads, in the order the profile draws them. */
export const ROUTINE_GROUPS: readonly RoutineGroupKey[] = ["daily", "weekly", "monthly", "custom"]

const LABELS: Record<RoutineGroupKey, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  custom: "Custom",
}

/** The groups as one head each, with the empty ones dropped and each head's routines A to Z. */
export interface RoutineGroup<T extends GroupedRoutine = GroupedRoutine> {
  key: RoutineGroupKey
  label: string
  items: T[]
}

const MINUTES_A_DAY = 24 * 60
const MINUTES_A_WEEK = 7 * MINUTES_A_DAY
const MINUTES_A_MONTH = 30 * MINUTES_A_DAY

const isAny = (field: string) => field === "*" || field === "?"

/** Which head a routine's schedule puts it under. */
export function routineGroupOf(schedule: CronSchedule): RoutineGroupKey {
  const value = readSchedule(schedule)
  if (value.kind === "interval") {
    if (value.minutes <= MINUTES_A_DAY) return "daily"
    if (value.minutes % MINUTES_A_WEEK === 0) return "weekly"
    // One month's span and no more: sixty days or ninety wears no name among the three, so it is
    // Custom rather than a monthly routine that only runs four times a year.
    if (value.minutes === MINUTES_A_MONTH) return "monthly"
    return "custom"
  }
  if (value.kind !== "cron") return "custom"
  const fields = value.expr.trim().split(/\s+/)
  if (fields.length !== 5) return "custom"
  const [, , dayOfMonth, month, dayOfWeek] = fields
  // A month named means a yearly date, and a field shape this doesn't know names nothing.
  if (!isAny(month)) return "custom"
  if (isAny(dayOfMonth)) return isAny(dayOfWeek) ? "daily" : "weekly"
  return isAny(dayOfWeek) ? "monthly" : "custom"
}

/** The routines grouped for the profile: every head that holds one, in the fixed order, A to Z. */
export function routineGroups<T extends GroupedRoutine>(jobs: readonly T[]): RoutineGroup<T>[] {
  const by = new Map<RoutineGroupKey, T[]>()
  for (const job of jobs) {
    const key = routineGroupOf(job.schedule)
    const held = by.get(key)
    if (held) held.push(job)
    else by.set(key, [job])
  }
  return ROUTINE_GROUPS.flatMap((key) => {
    const items = by.get(key)
    if (!items) return []
    items.sort((a, b) => a.title.localeCompare(b.title))
    return [{ key, label: LABELS[key], items }]
  })
}
