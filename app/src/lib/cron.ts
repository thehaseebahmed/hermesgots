import { connectionKey } from "@/lib/connection"
import type { Profile } from "@/lib/db"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { isPaused, toMillis, type StandingState } from "@/lib/routine-standing"
import {
  HermesError,
  controlCronJob,
  createCronJob,
  deleteCronJob,
  getCronJob,
  listCronJobs,
  listCronRuns,
  updateCronJob,
  type CronExecutionRun,
  type CronJob,
  type CronJobUpdate,
} from "@/lib/hermes"

export { isFailing, isFailingNow, isPaused } from "@/lib/routine-standing"
/** Bars shown per job. */
export const HISTORY_LENGTH = 24

export type CronRunStatus = "ok" | "failed" | "running" | "unknown"

/** One cron run from Hermes's execution ledger, through the Gots plugin. */
export interface CronRun {
  id: string
  jobId: string
  /** The session the run wrote in `state.db`, where the host paired one with this execution. */
  sessionId?: string
  startedAt: number
  finishedAt?: number
  status: CronRunStatus
  error?: string
}

/** How a run's ending is worded, toned and inked, wherever a run is drawn (a row, a strip, a bar). */
export const RUN_STATUS: Record<
  CronRunStatus,
  { words: string; tone: "success" | "destructive" | "warning" | "muted"; ink: string }
> = {
  ok: { words: "Succeeded", tone: "success", ink: "bg-success" },
  failed: { words: "Failed", tone: "destructive", ink: "bg-destructive" },
  running: { words: "Running", tone: "warning", ink: "bg-warning" },
  unknown: { words: "Unknown outcome", tone: "muted", ink: "bg-muted-foreground/40" },
}

function toRun(run: CronExecutionRun): CronRun | undefined {
  const startedAt = toMillis(run.started_at ?? run.claimed_at)
  if (!startedAt) return undefined
  // A completed agent turn can still fail to deliver.
  const status: CronRunStatus =
    run.status === "completed"
      ? run.delivery_outcome === "failed"
        ? "failed"
        : "ok"
      : run.status === "failed"
        ? "failed"
        : run.status === "claimed" || run.status === "running"
          ? "running"
          : "unknown"
  const error =
    run.error ?? (run.delivery_outcome === "failed" ? "The result couldn't be delivered." : null)
  return {
    id: run.id,
    jobId: run.job_id,
    sessionId: run.session_id || undefined,
    startedAt,
    finishedAt: toMillis(run.finished_at),
    status,
    error: error ?? undefined,
  }
}

export interface CronState {
  jobs: CronJob[]
  /** Each job's runs, oldest first. */
  runs: Record<string, CronRun[]>
}

/**
 * What a whole sync answered: the jobs, their runs, and how the ledger half went. `missing` is the
 * plugin being absent (a 404, or a route Hermes's CORS middleware never reached), `failed` any other
 * refusal — which the screen draws over the jobs it did get rather than throwing the jobs away.
 */
export interface CronSync extends CronState {
  ledger: "ok" | "missing" | "failed"
}

/**
 * The jobs read every caller shares: one in-flight promise per connection. The shell's slow pass and
 * the screen's door ask the same `/api/jobs` at once on first open, and a doubled Refresh asks it
 * twice; both join the read already out rather than sending a second request for one answer.
 */
const jobsInFlight = new Map<string, Promise<CronJob[]>>()

/**
 * A bot's jobs, with concurrent asks for one connection coalesced into the single request already
 * out. The promise is dropped as it settles, so the next read asks the host again; two bots on one
 * connection share it exactly as they share a stream and a cache.
 */
export function readJobs(profile: Profile): Promise<CronJob[]> {
  const key = connectionKey(profile)
  const held = jobsInFlight.get(key)
  if (held) return held
  const read = listCronJobs(profile, AbortSignal.timeout(READ_TIMEOUT_MS)).finally(() => {
    jobsInFlight.delete(key)
  })
  jobsInFlight.set(key, read)
  return read
}

/** The four states a screen narrows routines by, in the order their pills stand. */
export type RoutineFilter = "all" | "healthy" | "paused" | "failing"

/**
 * The pills over routines, each with the words it wears, the standings it keeps (the ones
 * `STANDING_GROUPS` draws under a heading, so a pill and a heading read one rule) and the sentence it
 * says when it keeps none.
 */
export const ROUTINE_FILTERS: readonly {
  key: RoutineFilter
  label: string
  empty: string
  keeps: (state: StandingState) => boolean
}[] = [
  { key: "all", label: "All", empty: "No routines yet.", keeps: () => true },
  {
    key: "healthy",
    label: "Healthy",
    empty: "No healthy routines.",
    keeps: (state) => state === "healthy" || state === "running",
  },
  { key: "paused", label: "Paused", empty: "No paused routines.", keeps: (s) => s === "paused" },
  { key: "failing", label: "Failing", empty: "No failing routines.", keeps: (s) => s === "failing" },
]

/** Whether one pill keeps a routine standing as `state`. */
export function keepsStanding(filter: RoutineFilter, state: StandingState): boolean {
  return (ROUTINE_FILTERS.find((one) => one.key === filter) ?? ROUTINE_FILTERS[0]).keeps(state)
}

/** What a pill says when it keeps nothing, by its key. */
export function emptyRoutines(filter: RoutineFilter): string {
  return (ROUTINE_FILTERS.find((entry) => entry.key === filter) ?? ROUTINE_FILTERS[0]).empty
}

/** The tone a routine's state is drawn in, one per state. */
export type RoutineTone = "secondary" | "warning" | "destructive" | "outline" | "success"

/** What a routine's badge says, and the tone it is drawn in. */
export interface RoutineState {
  word: "Paused" | "Running" | "Failing" | "No runs yet" | "Healthy"
  tone: RoutineTone
}

/**
 * A routine as its badge reads it: the one rule a screen draws a routine's state from, so the
 * routine's own screen and a card that ever grows a label again cannot word the same job
 * differently. `latest` is the job's newest run, where this device has one.
 */
export function routineState(job: CronJob, latest?: CronRun): RoutineState {
  if (isPaused(job)) return { word: "Paused", tone: "secondary" }
  if (job.state === "running" || latest?.status === "running") {
    return { word: "Running", tone: "warning" }
  }
  if (job.failureStreak > 0 || latest?.status === "failed") {
    return { word: "Failing", tone: "destructive" }
  }
  if (!latest) return { word: "No runs yet", tone: "outline" }
  return { word: "Healthy", tone: "success" }
}

/**
 * The sentence a failed cron call is drawn in: a host that has no cron says so in the app's own
 * words, a 404 says what it meant to the caller that knows (`missing`), and every other refusal is
 * the host's own sentence. A failure that is no refusal at all keeps the generic sentence.
 */
export function refusalWords(error: unknown, missing: string): string {
  if (error instanceof HermesError) {
    if (error.status === 501) return "Cron isn't available on this Hermes server."
    if (error.status === 404) return missing
    return error.message
  }
  return error instanceof Error ? error.message : "Couldn't load routines."
}

/**
 * Pause, resume or run a routine now. No screen reaches Hermes's client for a routine: this is the
 * one door, and it answers what the host holds after the write, `null` where it named no job.
 */
export function controlJob(
  profile: Profile,
  jobId: string,
  action: "pause" | "resume" | "run",
): Promise<CronJob | null> {
  return controlCronJob(profile, jobId, action)
}

/**
 * One routine as its host holds it, read by id. No screen reaches Hermes's client for a routine: this
 * is the one door, and a job the host no longer has is its 404, thrown for the screen to read.
 */
export function getRoutine(profile: Profile, jobId: string): Promise<CronJob> {
  return getCronJob(profile, jobId)
}

/**
 * Change a routine's settings: the fields the reader changed, and nothing else. No screen reaches
 * Hermes's client for a routine — this is the one door. The answer is the job the host now holds,
 * which is what a form re-bases its draft on.
 */
export function updateRoutine(
  profile: Profile,
  jobId: string,
  patch: CronJobUpdate,
): Promise<CronJob> {
  return updateCronJob(profile, jobId, patch)
}

/**
 * Make a routine from the five settings a form holds. The official `POST /api/jobs`, since a create
 * has nothing to be partial about; the answer is the job the host made, whose id the screen it lands
 * on names.
 */
export function createRoutine(profile: Profile, body: CronJobUpdate): Promise<CronJob> {
  return createCronJob(profile, body)
}

/**
 * Take a routine away, and its run history with it. The official `DELETE /api/jobs/<id>`; a host
 * that answers 404 is not a refusal, since the routine is gone either way.
 */
export function deleteRoutine(profile: Profile, jobId: string): Promise<void> {
  return deleteCronJob(profile, jobId)
}

/** The profile's jobs and their recent runs, with how the ledger half answered. */
export async function syncCron(profile: Profile): Promise<CronSync> {
  const [jobsResult, ledgerResult] = await Promise.allSettled([
    readJobs(profile),
    listCronRuns(profile, HISTORY_LENGTH, AbortSignal.timeout(READ_TIMEOUT_MS)),
  ])
  if (jobsResult.status === "rejected") throw jobsResult.reason
  const jobs = jobsResult.value
  const runs: Record<string, CronRun[]> = {}
  if (ledgerResult.status === "rejected") {
    const error = ledgerResult.reason
    // Hermes's 404 for an unknown route skips its CORS middleware, so the browser blocks it and
    // fetch fails without a status. /api/jobs on the same server got through, so that's the plugin.
    const missing = error instanceof HermesError && (error.status === 404 || !error.status)
    // A ledger that couldn't be read is not a reason to throw the jobs away: every job still draws,
    // and the section says its run history is missing rather than its routines.
    for (const job of jobs) runs[job.id] = []
    return { jobs, runs, ledger: missing ? "missing" : "failed" }
  }
  const ledger = ledgerResult.value
  for (const job of jobs) {
    runs[job.id] = (ledger[job.id] ?? [])
      .map(toRun)
      .filter((run): run is CronRun => run !== undefined)
      .sort((a, b) => a.startedAt - b.startedAt)
  }
  return { jobs, runs, ledger: "ok" }
}

/**
 * A bot's jobs alone, with no run ledger — the read the Routines row's slow pass asks (ADR 0201).
 * Whether a routine is failing is answered by the job's own fields (`isFailing`), so the ledger is a
 * second request per bot that a dot does not need. The host's refusal is thrown as it came, for the
 * caller to draw through `refusalWords`; a pass that gets no answer writes nothing rather than guess.
 * Concurrent asks for one connection share the request already out.
 */
export function syncJobs(profile: Profile): Promise<CronJob[]> {
  return readJobs(profile)
}
