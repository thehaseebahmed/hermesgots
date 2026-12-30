import type { AgentJob } from "../agents/types.ts"
import type { Clock } from "../model/runs.ts"
import { SCHEMA_VERSION } from "../model/types.ts"
import { readSchemaJson, writeJsonAtomic, WriteQueue } from "../store/fs.ts"
import { backgroundJobsPath } from "../store/paths.ts"

/** A background job as `/runs/live` lists it, its start in Unix seconds as a helper's is. */
export interface JobRow {
  id: string
  description: string
  started_at: number
}

/** A running background job with the end of its output, for its open view. */
export interface JobDetail extends JobRow {
  object: "gots.job"
  session_id: string
  status: "running"
  output: string
  total_bytes: number
  truncated: boolean
}

type JobsBySession = Record<string, JobRow[]>

interface JobsFile {
  schema: number
  sessions: JobsBySession
}

/**
 * The background jobs at work in each chat. They are kept on disk only so that the next service
 * process can say which ones went with this one: no job outlives the Claude Code that runs it.
 */
export class JobStore {
  #home: string
  #clock: Clock
  #queue = new WriteQueue()
  #running = new Map<string, JobsBySession>()

  constructor(home: string, clock: Clock) {
    this.#home = home
    this.#clock = clock
  }

  running(profile: string): JobsBySession {
    return this.#running.get(profile) ?? {}
  }

  /** Takes a chat's whole list of jobs, and answers with the list it replaces. */
  async set(profile: string, sessionId: string, jobs: AgentJob[]): Promise<JobRow[]> {
    const { [sessionId]: before = [], ...others } = this.running(profile)
    const now = Math.floor(this.#clock.now() / 1000)
    const rows = jobs.map((job) => ({
      ...job,
      started_at: before.find((one) => one.id === job.id)?.started_at ?? now,
    }))
    this.#running.set(profile, rows.length > 0 ? { ...others, [sessionId]: rows } : others)
    await this.#write(profile)
    return before
  }

  /** What an earlier service process left at work, by chat. */
  async leftBehind(profile: string): Promise<JobsBySession> {
    const file = await readSchemaJson<JobsFile>(
      backgroundJobsPath(this.#home, profile),
      SCHEMA_VERSION,
    )
    return file?.sessions ?? {}
  }

  /** Forgets what an earlier process left, once each chat has been told. */
  async forgetLeftBehind(profile: string): Promise<void> {
    await this.#write(profile)
  }

  async #write(profile: string): Promise<void> {
    const target = backgroundJobsPath(this.#home, profile)
    await this.#queue.run(target, () =>
      writeJsonAtomic(target, {
        schema: SCHEMA_VERSION,
        sessions: this.running(profile),
      } satisfies JobsFile),
    )
  }
}

/** What a chat is told of jobs that ended with Claude Code rather than by themselves. */
export function lostJobsText(jobs: JobRow[]): string {
  if (jobs.length === 1) {
    return `The background job "${jobs[0].description}" was lost: Claude Code stopped before it finished.`
  }
  return [
    `${jobs.length} background jobs were lost: Claude Code stopped before they finished.`,
    "",
    ...jobs.map((job) => `- ${job.description}`),
  ].join("\n")
}
