/** A cron job's schedule as Hermes stores it (`cron/jobs.py`'s `parse_schedule`). */
export interface CronSchedule {
  /** `interval`, `cron` or `once`. */
  kind?: string
  minutes?: number
  expr?: string
  runAt?: string
  /** What the user typed, or Hermes's own "every 30m" / "once at …". */
  display: string
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
const MONTH_NAMES = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
]

const list = new Intl.ListFormat("en", { type: "conjunction" })
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
const dayOfYear = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" })

/**
 * A stored schedule, read as the one thing it is: an interval's minutes, a cron expression, a
 * one-shot's instant, or a display nothing here can read.
 */
export type ScheduleValue =
  | { kind: "interval"; minutes: number }
  | { kind: "cron"; expr: string }
  | { kind: "once"; at: number }
  | { kind: "display"; text: string }

/** What a stored schedule is, before anything draws it. */
export function readSchedule(schedule: CronSchedule): ScheduleValue {
  if (schedule.kind === "interval" || (!schedule.kind && /^every \d+m$/.test(schedule.display))) {
    const minutes = schedule.minutes ?? Number(schedule.display.match(/\d+/)?.[0])
    if (minutes > 0) return { kind: "interval", minutes }
  }
  if (schedule.kind === "once" && schedule.runAt) {
    const at = Date.parse(schedule.runAt)
    if (!Number.isNaN(at)) return { kind: "once", at }
  }
  const expr = schedule.expr ?? schedule.display
  return describeCron(expr) === null
    ? { kind: "display", text: schedule.display }
    : { kind: "cron", expr }
}

/** "Mondays at 9:00", "Every 30 minutes", "Once on Oct 8 at 14:00"; Hermes's own text otherwise. */
export function describeSchedule(schedule: CronSchedule, nextRunAt?: string | null) {
  const value = readSchedule(schedule)
  switch (value.kind) {
    case "interval":
      return describeInterval(value.minutes)
    case "once":
      return `Once on ${describeDate(value.at)}`
    case "display":
      return value.text
    case "cron": {
      // `readSchedule` makes a cron value only of an expression these words read.
      const text = describeCron(value.expr) ?? value.expr
      const zone = hostZone(nextRunAt)
      return zone ? `${text} (${zone})` : text
    }
  }
}

function describeInterval(minutes: number) {
  const every = (n: number, unit: string) => (n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`)
  if (minutes % 1440 === 0) return every(minutes / 1440, "day")
  if (minutes % 60 === 0) return every(minutes / 60, "hour")
  return every(minutes, "minute")
}

function describeDate(at: number) {
  const date = new Date(at)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  const day = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  }).format(date)
  return `${day} at ${clock.format(date)}`
}

/** Plain words for the common 5-field cron shapes, or null. */
export function describeCron(expr: string) {
  const fields = expr.trim().split(/\s+/)
  if (fields.length !== 5) return null
  const [minute, hour, dom, month, dow] = fields
  const everyDay = dom === "*" && month === "*" && isAny(dow)

  if (everyDay && hour === "*") {
    if (minute === "*") return "Every minute"
    const step = stepOf(minute)
    if (step) return step === 1 ? "Every minute" : `Every ${step} minutes`
    // Minutes every so many apart, all the way round the hour: the interval says the same thing,
    // and says it in two words rather than fifteen clocks.
    const minutes = numbersIn(minute, 0, 59)
    const minuteStep = minutes ? cycleStep(minutes, 60) : null
    if (minuteStep) return minuteStep === 1 ? "Every minute" : `Every ${minuteStep} minutes`
  }
  const m = numberIn(minute, 0, 59)
  if (m === null) return null
  if (everyDay && hour === "*") return m === 0 ? "Every hour" : `Every hour at :${pad(m)}`
  const hourStep = stepOf(hour)
  if (everyDay && hourStep) {
    const every = hourStep === 1 ? "Every hour" : `Every ${hourStep} hours`
    return m === 0 ? every : `${every} at :${pad(m)}`
  }

  const hours = numbersIn(hour, 0, 23)
  if (!hours) return null
  // A day of times evenly spaced in whole hours reads as the interval rather than a row of clocks:
  // "1,5,9,13,17,21" is every four hours round the day, and a working day of them is every two
  // hours between its first time and its last.
  const spread = everyDay ? daySpread(hours) : null
  if (spread) {
    const every = spread.step === 1 ? "Every hour" : `Every ${spread.step} hours`
    if (spread.whole) return m === 0 ? every : `${every} at :${pad(m)}`
    // The day's times do not reach round the clock, so the words name the window they keep: the
    // interval alone would claim the runs the quiet hours do not make. Every time shares the minute,
    // so the window's own clocks already say it.
    const from = clock.format(new Date(2000, 0, 1, hours[0], m))
    const to = clock.format(new Date(2000, 0, 1, hours[hours.length - 1], m))
    return `${every} from ${from} to ${to}`
  }
  const at = `at ${list.format(hours.map((h) => clock.format(new Date(2000, 0, 1, h, m))))}`

  if (dom === "*" && month === "*") {
    const days = daysIn(dow)
    if (!days) return null
    return `${describeDays(days)} ${at}`
  }
  if (!isAny(dow)) return null
  const dates = numbersIn(dom, 1, 31)
  if (!dates) return null
  if (month === "*") return `Monthly on the ${list.format(dates.map(ordinal))} ${at}`
  const mon = nameOrNumber(month, MONTH_NAMES, 1, 12)
  if (mon === null || dates.length !== 1) return null
  return `Yearly on ${dayOfYear.format(new Date(2000, mon - 1, dates[0]))} ${at}`
}

function describeDays(days: number[]) {
  const key = days.join(",")
  if (days.length === 7) return "Every day"
  if (key === "1,2,3,4,5") return "Weekdays"
  if (key === "0,6") return "Weekends"
  return list.format(days.map((d) => `${DAYS[d]}s`))
}

const isAny = (field: string) => field === "*" || field === "?"

/** The step of a list of times that are evenly spaced, or null: the gap every one of them keeps. */
function evenStep(values: number[]) {
  if (values.length < 2) return null
  const step = values[1] - values[0]
  if (step < 1) return null
  return values.every((value, index) => index === 0 || value - values[index - 1] === step)
    ? step
    : null
}

/**
 * The step of a list of times that runs all the way round its cycle, or null: `1,5,9,13,17,21` of a
 * day's 24 hours is every 4, and `0,15,30,45` of an hour's 60 minutes is every 15. A minute list that
 * stops short is no interval, since calling it one would claim runs the schedule never makes.
 */
function cycleStep(values: number[], cycle: number) {
  const step = evenStep(values)
  return step && values.length * step === cycle ? step : null
}

/**
 * A day's times, as the interval they keep and whether it runs round the clock: `1,5,9,13,17,21` is
 * every four hours all day, and `9,13,17` is every four hours from nine in the morning to five in the
 * afternoon — three times or more, since two are a morning and an evening rather than a cadence.
 */
function daySpread(hours: number[]): { step: number; whole: boolean } | null {
  const step = evenStep(hours)
  if (!step) return null
  if (hours.length * step === 24) return { step, whole: true }
  return hours.length >= 3 ? { step, whole: false } : null
}

function stepOf(field: string) {
  const match = field.match(/^\*\/(\d+)$/)
  return match ? Number(match[1]) || null : null
}

function numberIn(field: string, min: number, max: number) {
  if (!/^\d+$/.test(field)) return null
  const n = Number(field)
  return n >= min && n <= max ? n : null
}

function numbersIn(field: string, min: number, max: number) {
  const values = field.split(",").map((part) => numberIn(part, min, max))
  if (values.some((n) => n === null)) return null
  return [...new Set(values as number[])].sort((a, b) => a - b)
}

function nameOrNumber(token: string, names: string[], min: number, max: number) {
  const named = names.indexOf(token.toLowerCase())
  if (named >= 0) return named + min
  return numberIn(token, min, max)
}

/** The weekdays a day-of-week field names (0 is Sunday, as is 7), sorted. */
function daysIn(field: string) {
  if (isAny(field)) return [0, 1, 2, 3, 4, 5, 6]
  const days = new Set<number>()
  for (const part of field.split(",")) {
    const [from, to] = part.split("-")
    const start = nameOrNumber(from, DAY_NAMES, 0, 7)
    const end = to === undefined ? start : nameOrNumber(to, DAY_NAMES, 0, 7)
    if (start === null || end === null || end < start || part.split("-").length > 2) return null
    for (let d = start; d <= end; d++) days.add(d % 7)
  }
  return [...days].sort((a, b) => a - b)
}

function ordinal(n: number) {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")
  return `${n}${suffix}`
}

const pad = (n: number) => String(n).padStart(2, "0")

/**
 * Cron times are the Hermes host's clock. When that differs from this device's, name the host's
 * offset, read from the next run's ISO time.
 */
function hostZone(nextRunAt?: string | null) {
  if (!nextRunAt) return null
  const match = nextRunAt.match(/(Z|([+-])(\d{2}):?(\d{2}))$/)
  const at = Date.parse(nextRunAt)
  if (!match || Number.isNaN(at)) return null
  const host = match[1] === "Z" ? 0 : (match[2] === "-" ? -1 : 1) * (+match[3] * 60 + +match[4])
  if (host === -new Date(at).getTimezoneOffset()) return null
  if (host === 0) return "UTC"
  const hours = Math.floor(Math.abs(host) / 60)
  const minutes = Math.abs(host) % 60
  return `UTC${host < 0 ? "−" : "+"}${hours}${minutes ? `:${pad(minutes)}` : ""}`
}

// -- The presets a routine's form offers --------------------------------------

/**
 * The shapes a routine's form can say — how often it runs, and for the timed ones, at what time —
 * plus `custom`, which is any other expression taken exactly as it was typed. A stored schedule no
 * preset rebuilds opens here rather than being rewritten into something that means less.
 */
export type SchedulePreset = "minutes" | "hours" | "daily" | "weekdays" | "once" | "custom"

/** A schedule as the form asks for it: the preset, its count or time, and the custom expression. */
export interface ScheduleChoice {
  preset: SchedulePreset
  /** Minutes, hours and once: how many. The other presets ignore it. */
  count: number
  /** Daily and weekdays: the wall time, `HH:MM`, on the bot's server's clock. */
  time: string
  /** Custom: the expression exactly as it is typed. */
  expr: string
}

/** What a form starts a choice at, before the reader says otherwise. */
const DEFAULTS = { count: 30, time: "09:00" } as const

/**
 * The choice a schedule string stands for. A shape no preset rebuilds — a monthly expression, a
 * named weekday — is `custom`, holding the text exactly as it was stored, so opening a routine and
 * saving something else can never rewrite a schedule the form cannot say.
 */
export function choiceOf(text: string): ScheduleChoice {
  const schedule = text.trim()
  // A custom choice carries the text it was read from, so switching a preset to Custom keeps what
  // the routine runs today rather than emptying the field.
  const custom: ScheduleChoice = { preset: "custom", ...DEFAULTS, expr: schedule }
  const every = schedule.match(/^(?:every\s+)?(\d+)\s*([mh])$/i)
  if (every) {
    const count = Number(every[1])
    const unit = every[2].toLowerCase()
    // Whole hours written in minutes read as hours: Hermes stores an hourly job as "60m", and a form
    // that called that "every few minutes: 60" would disagree with the "Every hour" beside it. An
    // expression written in hours stays as many hours.
    if (count > 0 && unit === "m" && count % 60 === 0)
      return { ...custom, preset: "hours", count: count / 60 }
    if (count > 0) return { ...custom, preset: unit === "m" ? "minutes" : "hours", count }
  }
  const once = schedule.match(/^in\s+(\d+)\s*m$/i)
  if (once && Number(once[1]) > 0) return { ...custom, preset: "once", count: Number(once[1]) }
  const at = timeOfCron(schedule)
  if (at) return { ...custom, preset: at.daily ? "daily" : "weekdays", time: at.time }
  return custom
}

/** The string the host parses for a choice: exactly the expression the form shows it sends. */
export function scheduleOf(choice: ScheduleChoice): string {
  const count = countOf(choice)
  switch (choice.preset) {
    case "minutes":
      return `${count}m`
    case "hours":
      return `${count}h`
    case "daily":
      return cronAt(choice.time, "*")
    case "weekdays":
      return cronAt(choice.time, "1-5")
    case "once":
      return `in ${count}m`
    case "custom":
      return choice.expr.trim()
  }
}

/** What a choice runs, in the app's own words — the same words the routine's card draws. */
export function describeChoice(choice: ScheduleChoice): string {
  const count = countOf(choice)
  switch (choice.preset) {
    case "minutes":
      return describeInterval(count)
    case "hours":
      return describeInterval(count * 60)
    case "once":
      return count === 1 ? "Once, a minute from now" : `Once, in ${count} minutes`
    case "daily":
    case "weekdays":
    case "custom":
      return describeCron(scheduleOf(choice)) ?? scheduleOf(choice)
  }
}

/** A count the form can act on: a whole number of at least one, whatever a field handed over. */
function countOf(choice: ScheduleChoice) {
  const count = Math.floor(choice.count)
  return Number.isFinite(count) && count > 0 ? count : 1
}

/** `HH:MM` as the minute and hour a cron expression names, or null. */
function fieldsOfTime(time: string) {
  const match = time.match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

/** The expression for a time of day, either every day or on weekdays. */
function cronAt(time: string, days: string) {
  const at = fieldsOfTime(time) ?? fieldsOfTime(DEFAULTS.time)!
  return `${at.minute} ${at.hour} * * ${days}`
}

/** A five-field expression at one time of day: every day, or Monday to Friday; else null. */
function timeOfCron(expr: string): { time: string; daily: boolean } | null {
  const fields = expr.split(/\s+/)
  if (fields.length !== 5) return null
  const [minute, hour, dom, month, dow] = fields
  if (dom !== "*" || month !== "*") return null
  if (!/^\d{1,2}$/.test(minute) || !/^\d{1,2}$/.test(hour)) return null
  const m = Number(minute)
  const h = Number(hour)
  if (m > 59 || h > 23) return null
  const time = `${pad(h)}:${pad(m)}`
  if (isAny(dow)) return { time, daily: true }
  if (dow === "1-5" || dow === "1,2,3,4,5") return { time, daily: false }
  return null
}
