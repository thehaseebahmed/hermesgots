/**
 * A bot's routines as its host's cron store holds them (`GET /api/jobs`), read field by field so a
 * job from another Hermes build can't draw a broken row. Import-free but for its sibling, so a unit
 * test reads it.
 */
import type { CronSchedule } from "./schedule.ts"

export interface CronJob {
  id: string
  /** The word a row draws for the job: the stored name, else the id it is stored under. */
  title: string
  schedule: CronSchedule
  enabled: boolean
  /** When it runs next, as the host writes it. */
  nextRunAt?: string | number | null
}

export function toCronJob(raw: unknown): CronJob | null {
  const job = (raw ?? {}) as Record<string, unknown>
  if (typeof job.id !== "string") return null
  const spec = (job.schedule && typeof job.schedule === "object" ? job.schedule : {}) as Record<
    string,
    unknown
  >
  const display = job.schedule_display ?? spec.display ?? spec.expr ?? job.schedule
  const name = typeof job.name === "string" ? job.name : ""
  const next = job.next_run_at
  return {
    id: job.id,
    title: name || job.id,
    schedule: {
      kind: typeof spec.kind === "string" ? spec.kind : undefined,
      minutes: typeof spec.minutes === "number" ? spec.minutes : undefined,
      expr: typeof spec.expr === "string" ? spec.expr : undefined,
      runAt: typeof spec.run_at === "string" ? spec.run_at : undefined,
      display: typeof display === "string" ? display : "",
    },
    enabled: job.enabled !== false,
    nextRunAt: typeof next === "string" || typeof next === "number" ? next : null,
  }
}

/** Every job in a `/api/jobs` answer that reads as one. */
export function cronJobsOf(body: unknown): CronJob[] {
  const jobs = (body as { jobs?: unknown } | null)?.jobs
  return (Array.isArray(jobs) ? jobs : []).flatMap((raw) => toCronJob(raw) ?? [])
}
