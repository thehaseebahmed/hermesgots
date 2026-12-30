/**
 * A routine's run, as a screen is handed it: the address it has, and the bot and job an address that
 * names only the run is resolved to.
 *
 * Hermes's execution ledger keys each attempt by a random UUID while the transcript lives in
 * `state.db` under its own session id (`sessionId`, attached by the plugin). A notification names
 * that session id and holds no bot or job, so the screen asks every enabled bot for its jobs and
 * runs (`routine-reads.ts`) and matches either id to find the bot it ran for (ADR 0210).
 */
import type { Profile } from "@/lib/db"
import type { CronJob } from "@/lib/hermes"
import type { CronRun } from "@/lib/cron"
import type { RoutineRead } from "@/lib/routine-reads"

/** One bot's answer, as the run screen asks for it: a bot, and what its host said of its routines. */
export interface BotRoutines {
  bot: Profile
  read?: RoutineRead
}

/** What a run was: the bot that ran it, the routine, and the run itself. */
export interface RunOwner {
  bot: Profile
  job: CronJob
  run: CronRun
}

/** The Routines list's own address (ADR 0242). */
export const ROUTINES_PATH = "/routines"

/**
 * One routine's page, beside the list where there is room: the bot and the job, since a job's id is
 * only its host's. `/routines/run/<id>` is the run screen's, kept apart from this address by React
 * Router ranking a static segment over a dynamic one (`scripts/test-routines-page.tsx` holds it).
 */
export function routinePath(profileId: string, jobId: string): string {
  return `${ROUTINES_PATH}/${encodeURIComponent(profileId)}/${encodeURIComponent(jobId)}`
}

/** The id that addresses a run on its screen and in push notifications: its session id, else its execution id. */
export function runAddress(run: Pick<CronRun, "id" | "sessionId">): string {
  return run.sessionId ?? run.id
}

/** The address a run's screen has, pushed on the routines section. */
export function routineRunPath(runId: string): string {
  return `/routines/run/${encodeURIComponent(runId)}`
}

/**
 * The bot and the job that ran this run, where any bot's answer holds it, or nothing where none does
 * — a run older than every answer's window, or one no bot of this device's ever ran.
 *
 * The answers are read in the order the bots were asked, so two bots holding a run of the same id
 * cannot make the screen flip between them.
 */
export function ownerOfRun(
  answers: readonly BotRoutines[],
  runId: string,
): RunOwner | undefined {
  if (!runId) return undefined
  for (const { bot, read } of answers) {
    const cron = read?.cron
    if (!cron) continue
    for (const job of cron.jobs) {
      const run = (cron.runs[job.id] ?? []).find(
        (one) => one.id === runId || one.sessionId === runId,
      )
      if (run) return { bot, job, run }
    }
  }
  return undefined
}
