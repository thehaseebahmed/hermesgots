/**
 * A bot's routines as its host holds them, and the day plan Routines draws of them: what keeps
 * failing, what runs now, what runs next, and the rest by when it runs. The jobs are the host's
 * `GET /api/jobs`, the runs the plugin's `GET /cron/runs`, both read field by field so a job from
 * another Hermes build can't draw a broken row. The form's values and the patch a save sends are here
 * too. Import-free but for its sibling, so a unit test reads it.
 */
import {
  choiceOf,
  describeChoice,
  describeSchedule,
  readSchedule,
  scheduleOf,
  type CronSchedule,
  type ScheduleChoice,
  type SchedulePreset,
} from "./schedule.ts"

export interface HostRoutine {
  id: string
  /** The stored name, else the id it is stored under. */
  name: string
  prompt: string
  skills: string[]
  /** Where a run's answer goes: `gots…` a chat of the bot's, `local` nowhere, else another target. */
  deliver: string
  schedule: CronSchedule
  enabled: boolean
  /** `scheduled`, `paused`, `running`, `completed` or `error`, as the host keeps it. */
  state: string
  nextRunAt?: number
  lastRunAt?: number
  /** `ok`, `error` or `delivery_failed`. */
  lastStatus?: string
  lastError?: string
  failureStreak: number
}

/** A next run as the host writes it: an ISO time, or seconds or milliseconds since 1970. */
export function timeOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0)
    return value < 1e12 ? value * 1000 : value
  if (typeof value === "string" && value) {
    const at = Date.parse(value)
    return Number.isNaN(at) ? undefined : at
  }
  return undefined
}

const text = (value: unknown) => (typeof value === "string" ? value : "")

export function routineOf(raw: unknown): HostRoutine | null {
  const job = (raw ?? {}) as Record<string, unknown>
  if (typeof job.id !== "string" || !job.id) return null
  const spec = (job.schedule && typeof job.schedule === "object" ? job.schedule : {}) as Record<
    string,
    unknown
  >
  const display = job.schedule_display ?? spec.display ?? spec.expr ?? job.schedule
  const streak = Number(job.failure_streak)
  return {
    id: job.id,
    name: text(job.name).trim() || job.id,
    prompt: text(job.prompt),
    skills: Array.isArray(job.skills)
      ? job.skills.filter((s): s is string => typeof s === "string")
      : [],
    deliver: text(job.deliver),
    schedule: {
      kind: typeof spec.kind === "string" ? spec.kind : undefined,
      minutes: typeof spec.minutes === "number" ? spec.minutes : undefined,
      expr: typeof spec.expr === "string" ? spec.expr : undefined,
      runAt: typeof spec.run_at === "string" ? spec.run_at : undefined,
      display: typeof display === "string" ? display : "",
    },
    enabled: job.enabled !== false,
    state: text(job.state),
    nextRunAt: timeOf(job.next_run_at),
    lastRunAt: timeOf(job.last_run_at),
    lastStatus: text(job.last_status) || undefined,
    lastError: text(job.last_error) || undefined,
    failureStreak: Number.isFinite(streak) && streak > 0 ? Math.floor(streak) : 0,
  }
}

/** Every job in a `/api/jobs` answer that reads as one. */
export function routinesOf(body: unknown): HostRoutine[] {
  const jobs = (body as { jobs?: unknown } | null)?.jobs
  return (Array.isArray(jobs) ? jobs : []).flatMap((raw) => routineOf(raw) ?? [])
}

// -- Runs ----------------------------------------------------------------------

export interface HostRun {
  id: string
  status: "ok" | "failed" | "running" | "unknown"
  /** When it started, else when it was claimed, else when it finished. */
  at: number
  /** Seconds it took, once it finished. */
  dur?: number
  error?: string
  /** It finished, and only handing its answer on failed. */
  delivery?: boolean
  /** The host session that holds what it was asked, what it did and what it said. */
  session?: string
}

/** One run in a `/cron/runs` answer: a delivery that failed makes a finished run a failed one. */
export function runOf(raw: unknown): HostRun | null {
  const run = (raw ?? {}) as Record<string, unknown>
  const started = timeOf(run.started_at)
  const finished = timeOf(run.finished_at)
  const at = started ?? timeOf(run.claimed_at) ?? finished
  if (at === undefined) return null
  const raw_status = text(run.status)
  const delivery = raw_status === "completed" && text(run.delivery_outcome) === "failed"
  const status: HostRun["status"] =
    raw_status === "completed"
      ? delivery
        ? "failed"
        : "ok"
      : raw_status === "failed"
        ? "failed"
        : raw_status === "claimed" || raw_status === "running"
          ? "running"
          : "unknown"
  return {
    id: typeof run.id === "string" || typeof run.id === "number" ? String(run.id) : String(at),
    status,
    at,
    dur:
      started !== undefined && finished !== undefined && finished >= started
        ? Math.round((finished - started) / 1000)
        : undefined,
    error: text(run.error) || undefined,
    ...(delivery && { delivery }),
    session: text(run.session_id) || undefined,
  }
}

/** A `/cron/runs` answer as each job's runs, oldest first. */
export function runsByJob(body: unknown): Record<string, HostRun[]> {
  const jobs = (body as { jobs?: unknown } | null)?.jobs
  const out: Record<string, HostRun[]> = {}
  if (!jobs || typeof jobs !== "object") return out
  for (const [id, list] of Object.entries(jobs as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue
    out[id] = list.flatMap((raw) => runOf(raw) ?? []).sort((a, b) => a.at - b.at)
  }
  return out
}

// -- Standing ------------------------------------------------------------------

export type Standing = "fail" | "running" | "paused" | "ok"

export const isPaused = (r: HostRoutine) => !r.enabled || r.state === "paused"

export function isFailing(r: HostRoutine) {
  return r.failureStreak > 0 || r.lastStatus === "error" || r.lastStatus === "delivery_failed"
}

/** Where a routine stands: running beats paused, paused beats failing, a failure beats fine. */
export function standingOf(r: HostRoutine, runs: readonly HostRun[] = []): Standing {
  if (r.state === "running" || runs[runs.length - 1]?.status === "running") return "running"
  if (isPaused(r)) return "paused"
  if (isFailing(r)) return "fail"
  return "ok"
}

/** A failing routine's headline: a run that finished but couldn't hand its answer on says so. */
export function failWords(streak: number, delivery = false) {
  if (delivery) return "Last delivery failed"
  return streak > 1 ? `Failed ${streak} times in a row` : "Last run failed"
}

/** How many times in a row it failed: the host's own count, else its last runs'. */
export function streakOf(r: HostRoutine, runs: readonly HostRun[] = []) {
  if (r.failureStreak) return r.failureStreak
  let n = 0
  for (let i = runs.length - 1; i >= 0 && runs[i].status === "failed"; i--) n++
  return n || (isFailing(r) ? 1 : 0)
}

export type Kind = "daily" | "weekly" | "often" | "other"

/** Where the home's How often chips file a routine. */
export function kindOf(schedule: CronSchedule): Kind {
  const value = readSchedule(schedule)
  if (value.kind === "interval") return value.minutes < 1440 ? "often" : "daily"
  if (value.kind !== "cron") return "other"
  const [minute, hour, dom, month, dow] = value.expr.trim().split(/\s+/)
  if (dom !== "*" || month !== "*") return "other"
  if (!/^\d+$/.test(minute) || !/^\d+$/.test(hour)) return "often"
  if (dow === "*" || dow === "?" || dow === "1-5" || dow === "1,2,3,4,5") return "daily"
  if (/^\d$/.test(dow) || /^(sun|mon|tue|wed|thu|fri|sat)$/i.test(dow)) return "weekly"
  return "other"
}

/** Its schedule in the app's words, "Weekdays at 08:00", "Every 30 minutes". */
export function wordsOf(r: HostRoutine) {
  const words = describeSchedule(
    r.schedule,
    r.nextRunAt ? new Date(r.nextRunAt).toISOString() : null,
  )
  return words || "No schedule"
}

// -- The day plan --------------------------------------------------------------

export interface Planned {
  routine: HostRoutine
  /** When it runs next, where the host says. */
  next?: number
}

export interface DayPlan {
  fails: HostRoutine[]
  running: HostRoutine[]
  /** What runs next, drawn large. */
  hero?: Planned
  /** The rest still to run before midnight. */
  today: Planned[]
  /** Everything after, and anything the host gives no next run. */
  later: Planned[]
  paused: HostRoutine[]
}

/** The home's day: each routine once, in the band its standing puts it in, soonest first. */
export function planOf(
  routines: readonly HostRoutine[],
  runs: Readonly<Record<string, readonly HostRun[]>>,
  now: number,
): DayPlan {
  const plan: DayPlan = { fails: [], running: [], today: [], later: [], paused: [] }
  const upcoming: Planned[] = []
  for (const r of routines) {
    const standing = standingOf(r, runs[r.id])
    if (standing === "fail") plan.fails.push(r)
    else if (standing === "running") plan.running.push(r)
    else if (standing === "paused") plan.paused.push(r)
    else upcoming.push({ routine: r, next: r.nextRunAt })
  }
  upcoming.sort(
    (a, b) =>
      (a.next ?? Infinity) - (b.next ?? Infinity) || a.routine.name.localeCompare(b.routine.name),
  )
  const midnight = new Date(now)
  midnight.setHours(24, 0, 0, 0)
  const [first, ...rest] = upcoming
  if (first?.next !== undefined) plan.hero = first
  else if (first) rest.unshift(first)
  for (const p of rest) {
    if (p.next !== undefined && p.next < midnight.getTime()) plan.today.push(p)
    else plan.later.push(p)
  }
  const byName = (a: HostRoutine, b: HostRoutine) => a.name.localeCompare(b.name)
  plan.fails.sort((a, b) => streakOf(b) - streakOf(a) || byName(a, b))
  plan.running.sort(byName)
  plan.paused.sort(byName)
  return plan
}

/** The last `n` finished runs as the strip's bars, with grey where there was none yet. */
export function stripOf(runs: readonly HostRun[], n: number): ("ok" | "fail" | null)[] {
  const done = runs.filter((r) => r.status === "ok" || r.status === "failed")
  const out: ("ok" | "fail" | null)[] = []
  for (let i = 0; i < n; i++) {
    const r = done[done.length - n + i]
    out.push(r ? (r.status === "ok" ? "ok" : "fail") : null)
  }
  return out
}

export function runsLine(runs: readonly HostRun[]) {
  const done = runs.filter((r) => r.status === "ok" || r.status === "failed")
  const bad = done.filter((r) => r.status === "failed").length
  return done.length
    ? `Last ${done.length} ${done.length === 1 ? "run" : "runs"} · ${bad ? `${bad} failed` : done.length === 1 ? "it succeeded" : "all succeeded"}`
    : "No runs yet"
}

/** A run that stayed silent says it friendly, rather than echoing Hermes's `[SILENT]` marker. */
export function saidWords(text: string) {
  const trimmed = text.trim()
  return /^\[silent\]$/i.test(trimmed) ? "No response" : trimmed
}

/** How long a run took: "26s", "4m 10s". */
export function durOf(seconds?: number) {
  if (seconds === undefined) return ""
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return s ? `${m}m ${s}s` : `${m}m`
}

// -- Times, in this device's clock -------------------------------------------

const CLOCK = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" })
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "long" })
const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })

export const clockOf = (at: number) => CLOCK.format(at)

const startOf = (at: number) => {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** "Today", "Yesterday", "Tomorrow", a weekday within the week, else "Dec 15". */
export function dayOf(at: number, now: number) {
  const diff = Math.round((startOf(at) - startOf(now)) / 86_400_000)
  if (diff === 0) return "Today"
  if (diff === -1) return "Yesterday"
  if (diff === 1) return "Tomorrow"
  if (Math.abs(diff) < 7) return WEEKDAY.format(at)
  return DATE.format(at)
}

/** The day as it reads mid-sentence: "today", "on Monday". */
export function dayLow(at: number, now: number) {
  const d = dayOf(at, now)
  return /^(Today|Yesterday|Tomorrow)$/.test(d) ? d.toLowerCase() : `on ${d}`
}

/** "in 12 minutes", "in 3 hours 20 min", "in 2 days". */
export function inWords(at: number, now: number) {
  const m = Math.max(0, Math.round((at - now) / 60_000))
  if (m < 1) return "now"
  if (m < 60) return `in ${m} ${m === 1 ? "minute" : "minutes"}`
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h < 24) return `in ${h} ${h === 1 ? "hour" : "hours"}${r ? ` ${r} min` : ""}`
  const d = Math.round(m / 1440)
  return `in ${d} ${d === 1 ? "day" : "days"}`
}

// -- The form ------------------------------------------------------------------

/** Where the answer lands, as the form offers it; `keep` is a target the form can't name. */
export type Deliver = "chats" | "none" | "keep"

export interface RoutineForm {
  name: string
  prompt: string
  preset: SchedulePreset
  /** A count, an `HH:MM` time or an expression, as the preset asks. */
  at: string
  deliver: Deliver
  skills: string[]
}

/** The form's presets are the app's own (`lib/schedule`): the same six, in the same words. */
export const PRESETS: Record<SchedulePreset, string> = {
  minutes: "Every N minutes",
  hours: "Every N hours",
  daily: "Every day",
  weekdays: "Weekdays",
  once: "Once",
  custom: "Custom",
}

/** The field each preset fills in, and what it starts at. */
export const PRESET_FIELD: Record<SchedulePreset, string> = {
  minutes: "Minutes between runs",
  hours: "Hours between runs",
  daily: "At",
  weekdays: "At",
  once: "Minutes from now",
  custom: "Cron expression",
}

export const PRESET_DEFAULT: Record<SchedulePreset, string> = {
  minutes: "30",
  hours: "2",
  daily: "08:00",
  weekdays: "08:00",
  once: "10",
  custom: "0 9 * * 1",
}

/** The stored schedule as the string the host's parser reads as the same thing. */
export function scheduleTextOf(r: HostRoutine): string {
  const value = readSchedule(r.schedule)
  switch (value.kind) {
    case "interval":
      return `${value.minutes}m`
    case "cron":
      return value.expr
    case "once":
      return r.schedule.runAt ?? new Date(value.at).toISOString()
    case "display":
      return value.text
  }
}

/** A job storing no target publishes nowhere, as `local` does; keeping it unchanged keeps its `""`. */
export const deliverOf = (deliver: string): Deliver =>
  /^gots(:(main)?)?$/.test(deliver) ? "chats" : deliver === "local" || !deliver ? "none" : "keep"

const atOf = (choice: ScheduleChoice) =>
  choice.preset === "custom"
    ? choice.expr
    : choice.preset === "daily" || choice.preset === "weekdays"
      ? choice.time
      : String(choice.count)

export function formOf(r: HostRoutine): RoutineForm {
  const choice = choiceOf(scheduleTextOf(r))
  return {
    name: r.name === r.id ? "" : r.name,
    prompt: r.prompt,
    preset: choice.preset,
    at: atOf(choice),
    deliver: deliverOf(r.deliver),
    skills: [...r.skills],
  }
}

export function newForm(): RoutineForm {
  return {
    name: "",
    prompt: "",
    preset: "daily",
    at: PRESET_DEFAULT.daily,
    deliver: "chats",
    skills: [],
  }
}

/** The choice the form's preset and field stand for. */
export function choiceOfForm(f: RoutineForm): ScheduleChoice {
  const count = Number(f.at.trim())
  return {
    preset: f.preset,
    count: Number.isFinite(count) ? count : 0,
    time: f.at.trim(),
    expr: f.at.trim(),
  }
}

/** Why the form's When can't be saved, or nothing. */
function whenProblem(f: RoutineForm): string | undefined {
  const at = f.at.trim()
  switch (f.preset) {
    case "minutes":
    case "hours":
    case "once":
      return /^\d+$/.test(at) && Number(at) > 0 ? undefined : "Say how many, as a whole number."
    case "daily":
    case "weekdays": {
      const m = at.match(/^(\d{1,2}):(\d{2})$/)
      return m && Number(m[1]) < 24 && Number(m[2]) < 60
        ? undefined
        : "Say the time as HH:MM, like 08:00."
    }
    case "custom":
      return at ? undefined : "Say when the routine runs."
  }
}

/** What the form's When says in words. */
export function formWords(f: RoutineForm) {
  return whenProblem(f) ? "" : describeChoice(choiceOfForm(f))
}

/** What a save can't do with the form, in the sentence a reader is told, or nothing. */
export function formProblem(f: RoutineForm, creating: boolean): string | undefined {
  if (!f.name.trim()) return "Name the routine."
  if (creating && !f.prompt.trim()) return "Say what the routine does."
  return whenProblem(f)
}

export interface RoutineBody {
  name?: string
  prompt?: string
  schedule?: string
  deliver?: string
  skills?: string[]
}

const DELIVER: Record<Exclude<Deliver, "keep">, string> = { chats: "gots", none: "local" }

/** A create's body: all five settings. */
export function bodyOf(f: RoutineForm): Required<RoutineBody> {
  return {
    name: f.name.trim(),
    prompt: f.prompt,
    schedule: scheduleOf(choiceOfForm(f)),
    deliver: f.deliver === "keep" ? DELIVER.chats : DELIVER[f.deliver],
    skills: [...f.skills],
  }
}

const sameNames = (one: readonly string[], two: readonly string[]) =>
  one.length === two.length && one.every((name) => two.includes(name))

/**
 * A save's patch: each field that differs from the routine the form opened with, and nothing else,
 * so a setting the form can't show is never rewritten. A schedule the form opened unchanged, a
 * Custom one included, is never sent back.
 */
export function patchOf(r: HostRoutine, f: RoutineForm): RoutineBody {
  const opened = formOf(r)
  const patch: RoutineBody = {}
  const name = f.name.trim()
  if (name && name !== opened.name) patch.name = name
  if (f.prompt !== opened.prompt) patch.prompt = f.prompt
  if (f.preset !== opened.preset || f.at.trim() !== opened.at.trim())
    patch.schedule = scheduleOf(choiceOfForm(f))
  if (f.deliver !== opened.deliver && f.deliver !== "keep") patch.deliver = DELIVER[f.deliver]
  if (!sameNames(f.skills, opened.skills)) patch.skills = [...f.skills]
  return patch
}
