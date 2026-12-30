/**
 * What the Routines board draws: Hermes's routines, as the host keeps them (a name, a prompt, a
 * schedule, where the answer lands and the skills it may use), with their runs worked out from the
 * schedule. The board's clock stands at Tuesday 15 December, 08:48 on Hermes's server, so every
 * story reads the same.
 */
import type { SchedulePreset } from "@/lib/schedule"
import type { ToolRow } from "./code-data"
import type { Run } from "./work-marks"

/** Minutes since Sunday 00:00 of this week: Tuesday, 08:48. */
export const NOW = 2 * 1440 + 8 * 60 + 48

export interface Schedule {
  /** Every so many minutes, from `off` past midnight on Sunday. */
  every?: number
  off?: number
  /** At this minute of the day, on these days of the week (0 is Sunday) or every day. */
  at?: number
  days?: number[]
  /** Once, at this moment. */
  once?: number
}

export type Kind = "daily" | "weekly" | "often" | "other"
export type RoutineState = "ok" | "fail" | "running" | "paused" | "setting"

export interface Routine {
  id: string
  name: string
  who: string
  schedule: Schedule
  words: string
  kind: Kind
  prompt: string
  said: string
  skills: string[]
  /** Which runs failed, counted back from the latest (0 is the last run). */
  fails: number[]
  error?: string
  tools: ToolRow[]
  state: RoutineState
  /** How many runs in a row failed, for a failing routine. */
  streak?: number
  /** Where its answer lands: the bot's main chat, or nowhere but its run history. */
  deliver?: "chats" | "none"
  /** Made just now, so it has no runs yet. */
  fresh?: boolean
}

export const ROUTINES: Routine[] = [
  {
    id: "fares",
    name: "Watch Lisbon fares",
    who: "hermes",
    schedule: { every: 360, off: 180 },
    words: "Every 6 hours",
    kind: "often",
    prompt:
      "Check direct flights from Amsterdam to Lisbon for the first two weeks of March. Tell me the cheapest one and how its price moved since last time.",
    said: "Cheapest direct flight is €142 on March 3, down €18 since last night. Two other dates are under €160: March 5 and March 9.",
    skills: ["web-search", "browser"],
    fails: [7],
    tools: [
      { verb: "Searched the web", what: "direct flights Amsterdam to Lisbon, March" },
      { verb: "Opened", what: "three airline fare calendars" },
    ],
    state: "ok",
  },
  {
    id: "brief",
    name: "Morning brief",
    who: "hermes",
    schedule: { at: 450, days: [1, 2, 3, 4, 5] },
    words: "Weekdays at 07:30",
    kind: "daily",
    prompt:
      "Every weekday morning, tell me what needs me today: routines that failed, code that’s ready, and the weather after work.",
    said: "Three things today. The router backup failed again, the Storybook pull request passed its checks, and it rains after 15:00.",
    skills: ["web-search", "memory"],
    fails: [],
    tools: [
      { verb: "Read", what: "its routines and sessions" },
      { verb: "Searched the web", what: "weather Amsterdam today" },
    ],
    state: "ok",
  },
  {
    id: "backup",
    name: "Back up the router",
    who: "hermes",
    schedule: { at: 180 },
    words: "Every day at 03:00",
    kind: "daily",
    prompt:
      "Copy the router’s settings to /backups/router with today’s date in the file name. Keep the last 30.",
    said: "Saved router-2026-12-11.tar to /backups/router. 30 backups kept.",
    skills: ["terminal", "files"],
    fails: [0, 1, 2],
    error: "ssh: connect to host router.lan port 22: Connection refused",
    tools: [{ verb: "Ran", what: 'ssh admin@router.lan "export-config"', term: true }],
    state: "fail",
    streak: 3,
  },
  {
    id: "papers",
    name: "Sort new research papers",
    who: "hermes",
    schedule: { every: 60 },
    words: "Every hour",
    kind: "often",
    prompt:
      "Look for new papers on small language models. Save any good ones to Research with a three-line summary.",
    said: "Two new papers on small language models. I saved both to Research with a three-line summary each.",
    skills: ["web-search", "files"],
    fails: [15],
    tools: [
      { verb: "Searched the web", what: "new papers small language models" },
      { verb: "Saved", what: "2 summaries to Research" },
    ],
    state: "running",
  },
  {
    id: "mail",
    name: "Sum up the day’s mail",
    who: "hermes",
    schedule: { at: 1110, days: [1, 2, 3, 4, 5] },
    words: "Weekdays at 18:30",
    kind: "daily",
    prompt: "At the end of each workday, sum up the mail I haven’t read in five lines or fewer.",
    said: "Four unread worth a look: the landlord about the boiler, a delivery slot for Thursday, and two newsletters you usually open.",
    skills: ["memory"],
    fails: [],
    tools: [{ verb: "Read", what: "unread mail since 08:00" }],
    state: "ok",
  },
  {
    id: "deps",
    name: "Check app dependencies",
    who: "hermes",
    schedule: { at: 960, days: [5] },
    words: "Fridays at 16:00",
    kind: "weekly",
    prompt:
      "Check the Gots app for outdated or vulnerable packages and tell me which ones are worth updating.",
    said: "Two updates are worth it: vite has a security fix, and @capacitor/core has a new minor version. Nothing else is urgent.",
    skills: ["terminal"],
    fails: [],
    tools: [
      { verb: "Ran", what: "pnpm outdated", term: true },
      { verb: "Ran", what: "pnpm audit", term: true },
    ],
    state: "ok",
  },
  {
    id: "digest",
    name: "Weekly homelab digest",
    who: "hermes",
    schedule: { at: 540, days: [1] },
    words: "Mondays at 09:00",
    kind: "weekly",
    prompt:
      "Every Monday, tell me how the home server did last week: disk space, uptime and anything that went wrong.",
    said: "A quiet week. The disk is 61% full, up 2%, and the server was up the whole time. The router backup failed twice.",
    skills: ["terminal"],
    fails: [],
    tools: [{ verb: "Ran", what: "df -h and uptime", term: true }],
    state: "ok",
  },
  {
    id: "gym",
    name: "Gym reminder",
    who: "hermes",
    schedule: { at: 1080, days: [1, 2, 3, 4, 5] },
    words: "Weekdays at 18:00",
    kind: "daily",
    prompt: "Remind me to pack my gym bag.",
    said: "Pack your gym bag. Tonight’s class starts at 19:00.",
    skills: [],
    fails: [],
    tools: [],
    state: "paused",
  },
  {
    id: "plants",
    name: "Water the plants",
    who: "hermes",
    schedule: { at: 480, days: [1, 4] },
    words: "Mondays and Thursdays at 08:00",
    kind: "other",
    prompt: "Remind me to water the plants.",
    said: "Time to water the plants.",
    skills: [],
    fails: [],
    tools: [],
    state: "paused",
  },
]

/** A super agent sees the other bots' routines too. */
export const OTHERS_ROUTINES: Routine[] = [
  {
    id: "cam",
    name: "Price check on the camera",
    who: "scout",
    schedule: { at: 720 },
    words: "Every day at 12:00",
    kind: "daily",
    prompt: "Check the price of the Fujifilm X-T5 at three shops.",
    said: "Still €1,699 at all three shops.",
    skills: ["web-search"],
    fails: [],
    tools: [{ verb: "Searched the web", what: "Fujifilm X-T5 price" }],
    state: "ok",
  },
  {
    id: "invoice",
    name: "Remind clients about invoices",
    who: "courier",
    schedule: { at: 540, days: [1] },
    words: "Mondays at 09:00",
    kind: "weekly",
    prompt: "List invoices more than 14 days overdue and draft a friendly reminder for each.",
    said: "One invoice is overdue. I drafted a reminder for you to send.",
    skills: ["memory"],
    fails: [],
    tools: [],
    state: "ok",
  },
]

export const SKILLS = ["web-search", "browser", "files", "terminal", "memory"]

export type Preset = SchedulePreset
export { PRESET_DEFAULT, PRESET_FIELD, PRESETS } from "@/lib/routine-plan"

const WEEKDAYS = [1, 2, 3, 4, 5]

/** `HH:MM` as minutes past midnight, or null. */
function minuteOf(at: string) {
  const m = at.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null
  return Number(m[1]) * 60 + Number(m[2])
}

/** A cron day field (`*`, `1`, `1,4`, `1-5`) as the days it names, or null for every day. */
function daysOf(field: string): number[] | null | undefined {
  if (field === "*") return null
  const days = new Set<number>()
  for (const part of field.split(",")) {
    const range = part.match(/^(\d)(?:-(\d))?$/)
    if (!range) return undefined
    const from = Number(range[1])
    const to = Number(range[2] ?? range[1])
    if (from > 7 || to > 7 || to < from) return undefined
    for (let d = from; d <= to; d++) days.add(d % 7)
  }
  return [...days].sort((a, b) => a - b)
}

/**
 * The schedule the form's choice stands for, so a routine's next run and its runs move with what
 * its When says. A custom expression is read when it is a time on some days (`M H * * D`), the shape
 * the board's routines use; anything else is null, and the form won't save it.
 */
export function scheduleOf(preset: Preset, value: string): Schedule | null {
  const count = Number(value.trim())
  const whole = Number.isInteger(count) && count > 0
  switch (preset) {
    case "minutes":
      return whole ? { every: count, off: NOW % count } : null
    case "hours":
      return whole ? { every: count * 60 } : null
    case "once":
      return whole ? { once: NOW + count } : null
    case "daily":
    case "weekdays": {
      const at = minuteOf(value)
      if (at === null) return null
      return preset === "daily" ? { at } : { at, days: WEEKDAYS }
    }
    case "custom": {
      const f = value.trim().split(/\s+/)
      if (f.length !== 5 || f[2] !== "*" || f[3] !== "*") return null
      const [m, h] = [Number(f[0]), Number(f[1])]
      if (!/^\d+$/.test(f[0]) || !/^\d+$/.test(f[1]) || m > 59 || h > 23) return null
      const days = daysOf(f[4])
      if (days === undefined) return null
      return days ? { at: h * 60 + m, days } : { at: h * 60 + m }
    }
  }
}

/** Where a preset files a routine on the home's chips. */
export function kindOf(preset: Preset, s: Schedule): Kind {
  if (preset === "minutes" || preset === "hours") return "often"
  if (preset === "once") return "other"
  if (s.days && s.days.length === 1) return "weekly"
  if (!s.days || s.days.join() === WEEKDAYS.join()) return "daily"
  return "other"
}

/** What the form's choice says in words, as the routine's schedule line. */
export function presetWords(preset: Preset, at: string) {
  const n = Number(at)
  if (preset === "daily") return `Every day at ${at}`
  if (preset === "weekdays") return `Weekdays at ${at}`
  if (preset === "hours") return n === 1 ? "Every hour" : `Every ${at} hours`
  if (preset === "minutes") return `Every ${at} minutes`
  if (preset === "once") return `Once, in ${at} minutes`
  return `Custom: ${at}`
}

/** A routine's schedule as the form fills it in when you edit it. */
export function presetOf(r: Routine): [Preset, string] {
  const s = r.schedule
  if (s.every)
    return s.every % 60 === 0 ? ["hours", String(s.every / 60)] : ["minutes", String(s.every)]
  if (s.at === undefined) return ["once", "10"]
  const days = s.days?.join(",")
  if (!days) return ["daily", clockOf(s.at)]
  if (days === WEEKDAYS.join(",")) return ["weekdays", clockOf(s.at)]
  return ["custom", `${s.at % 60} ${Math.floor(s.at / 60)} * * ${days}`]
}

/**
 * A routine made on the board, from the ask box, the form or a story's start: Hermes's, with no
 * runs yet. Every way of making one goes through here, so they can't drift apart.
 */
export function newRoutine(more: Partial<Routine> & Pick<Routine, "id" | "name">): Routine {
  return {
    who: "hermes",
    schedule: { at: 480, days: WEEKDAYS },
    words: "Weekdays at 08:00",
    kind: "daily",
    prompt: "",
    said: "",
    skills: [],
    fails: [],
    tools: [],
    state: "ok",
    deliver: "chats",
    fresh: true,
    ...more,
  }
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const pad = (n: number) => String(n).padStart(2, "0")

export const clockOf = (t: number) => {
  const m = ((t % 1440) + 1440) % 1440
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
}

/** The board's minute 0, Sunday 13 December 2026 at 00:00, as a calendar day. */
const SUNDAY = Date.UTC(2026, 11, 13)
const MONTH = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })

export function dayOf(t: number) {
  const diff = 2 - Math.floor(t / 1440)
  if (diff === 0) return "Today"
  if (diff === 1) return "Yesterday"
  if (diff === -1) return "Tomorrow"
  if (diff > 0 && diff < 7) return DAYS[(((2 - diff) % 7) + 7) % 7]
  return MONTH.format(SUNDAY + Math.floor(t / 1440) * 86_400_000)
}

export const dayLow = (t: number) => {
  const d = dayOf(t)
  return /^(Today|Yesterday|Tomorrow)$/.test(d) ? d.toLowerCase() : `on ${d}`
}

export function inWords(t: number) {
  const m = t - NOW
  if (m < 60) return `in ${m} minutes`
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h < 24) return `in ${h} ${h === 1 ? "hour" : "hours"}${r ? ` ${r} min` : ""}`
  const d = Math.round(m / 1440)
  return `in ${d} ${d === 1 ? "day" : "days"}`
}

/**
 * The moments a schedule fires, walking from `from` (not counting it) forward or back, up to `n` of
 * them. A timed schedule steps a day at a time and an interval a whole interval, so a weekly
 * routine's last 24 runs are as cheap as an hourly one's.
 */
function occurrences(s: Schedule, from: number, dir: 1 | -1, n: number) {
  const out: number[] = []
  if (s.once !== undefined) {
    if (dir === 1 ? s.once > from : s.once <= from) out.push(s.once)
    return out
  }
  if (s.every) {
    const off = s.off ?? 0
    const k = Math.floor((from - off) / s.every)
    let t = off + (dir === 1 ? k + 1 : k) * s.every
    while (out.length < n) {
      out.push(t)
      t += dir * s.every
    }
    return out
  }
  if (s.at === undefined || s.days?.length === 0) return out
  let day = Math.floor(from / 1440)
  // A day either fires or not, so a week's walk is enough to know it never will.
  for (let seen = 0; out.length < n && seen < 7 * (n + 1); seen++, day += dir) {
    const t = day * 1440 + s.at
    const dow = ((day % 7) + 7) % 7
    if (dir === 1 ? t <= from : t > from) continue
    if (!s.days || s.days.includes(dow)) out.push(t)
  }
  return out
}

/** The first moment after `from` the schedule fires, past `skip` runs you said to skip. */
export function nextOf(s: Schedule, from = NOW, skip = 0) {
  return occurrences(s, from, 1, skip + 1)[skip] ?? from
}

export interface RunRecord {
  t: number
  ok: boolean
  /** Seconds it took. */
  dur: number
  now?: boolean
}

/**
 * Its last runs, oldest first, worked out from the schedule and the ones that failed. A run made now
 * joins the end as one that worked; the failures before it stay where they were.
 */
export function runsOf(r: Routine, n = 24, ranNow = false): RunRecord[] {
  if (r.fresh && !ranNow) return []
  const past = r.fresh ? [] : occurrences(r.schedule, NOW, -1, n).reverse()
  const list: RunRecord[] = past.map((t, i) => ({
    t,
    ok: !r.fails.includes(past.length - 1 - i),
    dur: 18 + ((i * 7 + r.name.length) % 42),
  }))
  if (ranNow) {
    list.push({ t: NOW, ok: true, dur: 26, now: true })
    if (list.length > n) list.shift()
  }
  return list
}

/** The last `n` runs as the strip's bars, with grey where there was none yet. */
export function stripOf(runs: RunRecord[], n: number): Run[] {
  const out: Run[] = []
  for (let i = 0; i < n; i++) {
    const r = runs[runs.length - n + i]
    out.push(r ? (r.ok ? "ok" : "fail") : null)
  }
  return out
}

export function runsLine(runs: RunRecord[]) {
  const bad = runs.filter((r) => !r.ok).length
  return runs.length
    ? `Last ${runs.length} runs · ${bad ? `${bad} failed` : "all succeeded"}`
    : "No runs yet"
}
