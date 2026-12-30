import { Cron } from "croner"

export class ScheduleError extends Error {
  readonly status = 400
  readonly code = "invalid_schedule"

  constructor(message: string) {
    super(message)
    this.name = "ScheduleError"
  }
}

export interface StoredSchedule {
  kind: "interval" | "cron" | "once"
  minutes?: number
  expr?: string
  run_at?: string
  display: string
}

const INTERVAL_RE = /^(?:every\s+)?(-?\d+)\s*([mh])$/i
const RELATIVE_ONCE_RE = /^in\s+(-?\d+)\s*([mh])$/i
const ISO_PREFIX_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

export function systemTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
}

export function parseSchedule(raw: unknown, nowMs: number, timeZone?: string): StoredSchedule {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new ScheduleError("Say when the routine runs.")
  }
  const text = raw.trim()
  const tz = timeZone || systemTimezone()

  const intervalMatch = INTERVAL_RE.exec(text)
  if (intervalMatch) {
    const count = Number(intervalMatch[1])
    const unit = intervalMatch[2].toLowerCase()
    if (!Number.isInteger(count) || count <= 0) {
      throw new ScheduleError("Interval must be a positive number of minutes or hours.")
    }
    const minutes = unit === "h" ? count * 60 : count
    return {
      kind: "interval",
      minutes,
      display: `every ${minutes}m`,
    }
  }

  const onceMatch = RELATIVE_ONCE_RE.exec(text)
  if (onceMatch) {
    const count = Number(onceMatch[1])
    const unit = onceMatch[2].toLowerCase()
    if (!Number.isInteger(count) || count <= 0) {
      throw new ScheduleError("One-time delay must be a positive number of minutes or hours.")
    }
    const deltaMs = (unit === "h" ? count * 60 : count) * 60_000
    const runAt = new Date(nowMs + deltaMs).toISOString()
    return { kind: "once", run_at: runAt, display: `once at ${runAt}` }
  }

  if (ISO_PREFIX_RE.test(text)) {
    const parsedMs = Date.parse(text)
    if (Number.isNaN(parsedMs)) {
      throw new ScheduleError(`Invalid date/time schedule: '${text}'.`)
    }
    if (parsedMs <= nowMs) {
      throw new ScheduleError("One-time schedule must be in the future.")
    }
    const runAt = new Date(parsedMs).toISOString()
    return { kind: "once", run_at: runAt, display: `once at ${runAt}` }
  }

  const fields = text.split(/\s+/)
  if (fields.length !== 5) {
    throw new ScheduleError(
      `Invalid schedule '${text}'. Use an interval (30m, 2h), 'in 10m', ISO time, or 5-field cron.`,
    )
  }
  try {
    const cron = new Cron(text, { timezone: tz, paused: true })
    const next = cron.nextRun(new Date(nowMs))
    if (!next) {
      throw new ScheduleError(`Schedule '${text}' has no upcoming run.`)
    }
  } catch (err) {
    if (err instanceof ScheduleError) throw err
    throw new ScheduleError(`Invalid cron expression '${text}'.`)
  }

  return { kind: "cron", expr: text, display: text }
}

export function computeNextRunAt(
  schedule: StoredSchedule,
  afterMs: number,
  timeZone?: string,
): number | null {
  const tz = timeZone || systemTimezone()
  if (schedule.kind === "interval") {
    const minutes = schedule.minutes ?? 0
    if (!Number.isFinite(minutes) || minutes <= 0) return null
    return afterMs + minutes * 60_000
  }
  if (schedule.kind === "once") {
    if (!schedule.run_at) return null
    const atMs = Date.parse(schedule.run_at)
    if (Number.isNaN(atMs) || atMs <= afterMs) return null
    return atMs
  }
  if (!schedule.expr) return null
  const cron = new Cron(schedule.expr, { timezone: tz, paused: true })
  const next = cron.nextRun(new Date(afterMs))
  return next ? next.getTime() : null
}
