import { randomBytes } from "node:crypto"
import type { Clock } from "../model/runs.ts"
import { SCHEMA_VERSION } from "../model/types.ts"
import { RunError, type RunSupervisor } from "../runs/supervisor.ts"
import { readSchemaJson, writeJsonAtomic, WriteQueue } from "../store/fs.ts"
import { HostStore } from "../store/host-store.ts"
import { jobsPath } from "../store/paths.ts"
import { deliveryRef } from "./delivery.ts"
import { computeNextRunAt, parseSchedule, ScheduleError, type StoredSchedule } from "./schedule.ts"

export const MISSED_WINDOW_MS = 2 * 60 * 60_000
export const ROUTINE_APPROVAL_TIMEOUT_MS = 60 * 60_000
export const MAX_ROUTINE_NAME = 200
export const MAX_ROUTINE_PROMPT = 5000
/** How long an answer waits for a busy chat: a day outlives any turn a chat can hold. */
export const MAX_HELD_MS = 24 * 60 * 60_000
const DEFAULT_TICK_MS = 30_000
const MAX_STORED_RUNS = 500
const ALLOWED_EDIT_FIELDS = new Set(["name", "prompt", "schedule", "deliver", "skills"])

export class RoutineError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code = "routine_error") {
    super(message)
    this.name = "RoutineError"
    this.status = status
    this.code = code
  }
}

export interface RoutineJobRecord {
  id: string
  name: string
  prompt: string
  skills: string[]
  deliver: string
  schedule: StoredSchedule
  schedule_display: string
  enabled: boolean
  state: "scheduled" | "paused" | "running" | "completed" | "error"
  next_run_at: string | null
  last_run_at: string | null
  last_status?: "ok" | "error"
  last_error?: string
  failure_streak: number
  created_at: number
}

export interface RoutineRunRecord {
  id: string
  job_id: string
  status: "claimed" | "running" | "completed" | "failed"
  claimed_at: string
  started_at: string | null
  finished_at: string | null
  session_id: string | null
  error: string | null
  /** `failed` when the run's answer never reached its chat; the app marks such a run failed. */
  delivery_outcome?: "delivered" | "held" | "failed"
}

/** A routine's answer waiting for its chat's turn to end, written on a later tick. */
export interface HeldAnswer {
  key: string
  job_id: string
  exec_id: string
  run: string
  name: string
  ref: string
  text: string
  at: number
}

interface JobsFile {
  schema: number
  jobs: RoutineJobRecord[]
  runs: RoutineRunRecord[]
  held?: HeldAnswer[]
}

export interface RoutineSchedulerOptions {
  home: string
  hostStore: HostStore
  supervisor: RunSupervisor
  clock: Clock
  timeZone?: string
  tickMs?: number
  approvalTimeoutMs?: number
  afterClaimHook?: (info: {
    profile: string
    jobId: string
    execId: string
  }) => void | Promise<void>
  /** Told when a routine's run fails, once per run, so the user's devices hear of it. */
  onRunFailed?: (info: { profile: string; jobId: string; name?: string }) => void
}

function validateSkills(raw: unknown): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    throw new RoutineError("Skills must be a list of names.", 400, "invalid_request")
  }
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== "string" || !item.trim()) {
      throw new RoutineError("A skill's name can't be blank.", 400, "invalid_request")
    }
    out.push(item.trim())
  }
  return out
}

/**
 * Where a routine's reply goes: `local` keeps it with the routine's runs, and `gots` or
 * `gots:<chat>` also writes it into one of the bot's chats (ADR 0276, `delivery.ts`). Any other
 * target, such as another platform the plugin could reach, is refused.
 */
function validateDeliver(raw: unknown): string {
  if (raw === undefined || raw === null || raw === "" || raw === "local") return "local"
  if (typeof raw === "string" && (raw === "gots" || raw.startsWith("gots:"))) {
    if (raw.length > MAX_DELIVER) {
      throw new RoutineError("That chat's address is too long.", 400, "invalid_request")
    }
    return raw
  }
  throw new RoutineError(
    "This host can write a routine's reply into one of the bot's chats or keep it with its runs.",
    400,
    "unsupported_delivery",
  )
}

const MAX_DELIVER = 300

/** Hermes's way for a run to say it has nothing to tell: no message is written for it. */
const SILENT = "[SILENT]"

/** The prompt a routine runs: its skills, by name, ahead of what it asks. */
function routinePrompt(prompt: string, skills: string[]): string {
  if (skills.length === 0) return prompt
  return `Use ${skills.length === 1 ? "this skill" : "these skills"} for this task: ${skills.join(", ")}.\n\n${prompt}`
}

function validateEditPatch(
  body: Record<string, unknown>,
  nowMs: number,
  timeZone?: string,
): {
  name?: string
  prompt?: string
  schedule?: StoredSchedule
  deliver?: string
  skills?: string[]
} {
  const unknown = Object.keys(body)
    .filter((k) => !ALLOWED_EDIT_FIELDS.has(k))
    .sort()
  if (unknown.length > 0) {
    throw new RoutineError(
      `A routine takes only name, prompt, schedule, deliver, skills; not ${unknown.join(", ")}.`,
      400,
      "invalid_request",
    )
  }
  if (Object.keys(body).length === 0) {
    throw new RoutineError("Nothing to change.", 400, "invalid_request")
  }
  const out: {
    name?: string
    prompt?: string
    schedule?: StoredSchedule
    deliver?: string
    skills?: string[]
  } = {}
  if ("name" in body) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      throw new RoutineError("Name the routine.", 400, "invalid_request")
    }
    const trimmed = body.name.trim()
    if (trimmed.length > MAX_ROUTINE_NAME) {
      throw new RoutineError(
        `Name the routine in ${MAX_ROUTINE_NAME} characters or fewer.`,
        400,
        "invalid_request",
      )
    }
    out.name = trimmed
  }
  if ("prompt" in body) {
    if (typeof body.prompt !== "string") {
      throw new RoutineError("A prompt must be text.", 400, "invalid_request")
    }
    if (body.prompt.length > MAX_ROUTINE_PROMPT) {
      throw new RoutineError(
        `A prompt can be at most ${MAX_ROUTINE_PROMPT} characters.`,
        400,
        "invalid_request",
      )
    }
    out.prompt = body.prompt
  }
  if ("schedule" in body) {
    out.schedule = parseSchedule(body.schedule, nowMs, timeZone)
  }
  if ("deliver" in body) {
    out.deliver = validateDeliver(body.deliver)
  }
  if ("skills" in body) {
    out.skills = validateSkills(body.skills)
  }
  return out
}

export class RoutineScheduler {
  readonly home: string
  #hostStore: HostStore
  #supervisor: RunSupervisor
  #clock: Clock
  #timeZone?: string
  #tickMs: number
  #approvalTimeoutMs: number
  #afterClaimHook?: RoutineSchedulerOptions["afterClaimHook"]
  #onRunFailed?: RoutineSchedulerOptions["onRunFailed"]
  #queue = new WriteQueue()
  #activeRuns = new Map<string, Promise<void>>()
  #activeByJob = new Set<string>()
  #timer?: ReturnType<typeof setInterval>
  #stopped = false

  constructor(options: RoutineSchedulerOptions) {
    this.home = options.home
    this.#hostStore = options.hostStore
    this.#supervisor = options.supervisor
    this.#clock = options.clock
    this.#timeZone = options.timeZone
    this.#tickMs = options.tickMs ?? DEFAULT_TICK_MS
    this.#approvalTimeoutMs = options.approvalTimeoutMs ?? ROUTINE_APPROVAL_TIMEOUT_MS
    this.#afterClaimHook = options.afterClaimHook
    this.#onRunFailed = options.onRunFailed
  }

  #failed(profile: string, jobId: string, name: string | undefined): void {
    if (!this.#onRunFailed) return
    try {
      this.#onRunFailed({ profile, jobId, ...(name ? { name } : {}) })
    } catch (err) {
      console.error("[gots] failed to hand a routine failure on:", err)
    }
  }

  async #profiles(): Promise<string[]> {
    const cfg = await this.#hostStore.readConfig()
    return cfg && cfg.profiles.length > 0 ? cfg.profiles.map((p) => p.name) : ["default"]
  }

  async #readFile(profile: string): Promise<JobsFile> {
    return (
      (await readSchemaJson<JobsFile>(jobsPath(this.home, profile), SCHEMA_VERSION)) ?? {
        schema: SCHEMA_VERSION,
        jobs: [],
        runs: [],
      }
    )
  }

  async #mutate<T>(profile: string, fn: (file: JobsFile) => T | Promise<T>): Promise<T> {
    const target = jobsPath(this.home, profile)
    return this.#queue.run(target, async () => {
      const file = await this.#readFile(profile)
      const result = await fn(file)
      if (file.runs.length > MAX_STORED_RUNS) {
        file.runs = file.runs.slice(file.runs.length - MAX_STORED_RUNS)
      }
      await writeJsonAtomic(target, file)
      return result
    })
  }

  async recoverOnStartup(): Promise<void> {
    const nowIso = new Date(this.#clock.now()).toISOString()
    for (const profile of await this.#profiles()) {
      await this.#mutate(profile, (file) => {
        const failedJobs = new Set<string>()
        for (const run of file.runs) {
          if (run.status === "claimed" || run.status === "running") {
            run.status = "failed"
            run.finished_at = nowIso
            run.error = "Service restarted before this routine run finished."
            failedJobs.add(run.job_id)
          }
        }
        for (const job of file.jobs) {
          if (failedJobs.has(job.id)) {
            job.last_status = "error"
            job.last_error = "Service restarted before this routine run finished."
            job.failure_streak += 1
          }
          if (job.state === "running") {
            job.state = !job.enabled ? "paused" : job.next_run_at ? "scheduled" : "completed"
          }
        }
      })
    }
  }

  start(): void {
    this.#stopped = false
    if (this.#tickMs <= 0 || this.#timer) return
    this.#timer = setInterval(() => {
      void this.tick().catch(() => {
        // Keep interval alive across transient errors.
      })
    }, this.#tickMs)
    this.#timer.unref?.()
  }

  stop(): void {
    this.#stopped = true
    if (this.#timer) {
      clearInterval(this.#timer)
      this.#timer = undefined
    }
  }

  async waitForRoutines(): Promise<void> {
    while (this.#activeRuns.size > 0) {
      await Promise.allSettled([...this.#activeRuns.values()])
    }
  }

  async listJobs(profile: string, includeDisabled: boolean): Promise<RoutineJobRecord[]> {
    const file = await this.#readFile(profile)
    return includeDisabled ? file.jobs : file.jobs.filter((j) => j.enabled)
  }

  async createJob(profile: string, body: Record<string, unknown>): Promise<RoutineJobRecord> {
    const now = this.#clock.now()
    const name = typeof body.name === "string" ? body.name.trim() : ""
    if (!name) throw new RoutineError("Name the routine.", 400, "invalid_request")
    if (name.length > MAX_ROUTINE_NAME) {
      throw new RoutineError(
        `Name the routine in ${MAX_ROUTINE_NAME} characters or fewer.`,
        400,
        "invalid_request",
      )
    }
    const prompt = typeof body.prompt === "string" ? body.prompt : ""
    if (!prompt.trim())
      throw new RoutineError("Write a prompt for the routine.", 400, "invalid_request")
    if (prompt.length > MAX_ROUTINE_PROMPT) {
      throw new RoutineError(
        `A prompt can be at most ${MAX_ROUTINE_PROMPT} characters.`,
        400,
        "invalid_request",
      )
    }
    const schedule = parseSchedule(body.schedule, now, this.#timeZone)
    const deliver = validateDeliver(body.deliver)
    const skills = validateSkills(body.skills)
    const nextMs = computeNextRunAt(schedule, now, this.#timeZone)

    const job: RoutineJobRecord = {
      id: `job_${randomBytes(8).toString("hex")}`,
      name,
      prompt,
      skills,
      deliver,
      schedule,
      schedule_display: schedule.display,
      enabled: true,
      state: "scheduled",
      next_run_at: nextMs !== null ? new Date(nextMs).toISOString() : null,
      last_run_at: null,
      failure_streak: 0,
      created_at: now,
    }
    await this.#mutate(profile, (file) => {
      file.jobs.push(job)
    })
    return job
  }

  async updateJob(
    profile: string,
    jobId: string,
    body: Record<string, unknown>,
  ): Promise<RoutineJobRecord | null> {
    const now = this.#clock.now()
    const patch = validateEditPatch(body, now, this.#timeZone)
    return this.#mutate(profile, (file) => {
      const job = file.jobs.find((j) => j.id === jobId)
      if (!job) return null
      if (patch.name !== undefined) job.name = patch.name
      if (patch.prompt !== undefined) job.prompt = patch.prompt
      if (patch.deliver !== undefined) job.deliver = patch.deliver
      if (patch.skills !== undefined) job.skills = patch.skills
      if (patch.schedule !== undefined) {
        job.schedule = patch.schedule
        job.schedule_display = patch.schedule.display
        const nextMs = computeNextRunAt(patch.schedule, now, this.#timeZone)
        job.next_run_at = nextMs !== null ? new Date(nextMs).toISOString() : null
        if (job.enabled && job.state !== "running") job.state = "scheduled"
      }
      return job
    })
  }

  async deleteJob(profile: string, jobId: string): Promise<boolean> {
    return this.#mutate(profile, (file) => {
      const idx = file.jobs.findIndex((j) => j.id === jobId)
      if (idx === -1) return false
      file.jobs.splice(idx, 1)
      file.runs = file.runs.filter((r) => r.job_id !== jobId)
      const held = (file.held ?? []).filter((h) => h.job_id !== jobId)
      if (held.length > 0) file.held = held
      else delete file.held
      return true
    })
  }

  async pauseJob(profile: string, jobId: string): Promise<RoutineJobRecord | null> {
    return this.#mutate(profile, (file) => {
      const job = file.jobs.find((j) => j.id === jobId)
      if (!job) return null
      job.enabled = false
      if (job.state !== "running") job.state = "paused"
      return job
    })
  }

  async resumeJob(profile: string, jobId: string): Promise<RoutineJobRecord | null> {
    const now = this.#clock.now()
    return this.#mutate(profile, (file) => {
      const job = file.jobs.find((j) => j.id === jobId)
      if (!job) return null
      job.enabled = true
      const nextMs = computeNextRunAt(job.schedule, now, this.#timeZone)
      job.next_run_at = nextMs !== null ? new Date(nextMs).toISOString() : null
      if (job.state !== "running") {
        job.state = nextMs !== null ? "scheduled" : "completed"
      }
      return job
    })
  }

  async runJobNow(profile: string, jobId: string): Promise<RoutineJobRecord | null> {
    const jobKey = `${profile}\0${jobId}`
    if (this.#activeByJob.has(jobKey)) {
      throw new RoutineError("This routine is already running.", 409, "already_running")
    }
    const file = await this.#readFile(profile)
    const job = file.jobs.find((j) => j.id === jobId)
    if (!job) return null
    await this.#claimAndLaunch(profile, job, false)
    const fresh = (await this.#readFile(profile)).jobs.find((j) => j.id === jobId)
    return fresh ?? job
  }

  async listRuns(
    profile: string,
    perJob = 20,
    jobId?: string,
  ): Promise<{ object: "cron_runs"; jobs: Record<string, RoutineRunRecord[]> }> {
    const file = await this.#readFile(profile)
    const cap = Math.max(1, Math.min(200, Math.floor(perJob)))
    const jobs: Record<string, RoutineRunRecord[]> = {}
    for (const run of file.runs) {
      if (jobId && run.job_id !== jobId) continue
      const list = jobs[run.job_id] ?? []
      list.push(run)
      jobs[run.job_id] = list
    }
    for (const [id, list] of Object.entries(jobs)) {
      jobs[id] = list
        .sort((a, b) => Date.parse(b.claimed_at) - Date.parse(a.claimed_at))
        .slice(0, cap)
    }
    return { object: "cron_runs", jobs }
  }

  /**
   * Writes one answer into its chat, or holds it while a turn runs there. A chat that can't take it
   * at all is no failed routine: the run happened, and its answer stays with its runs.
   */
  async #deliver(profile: string, answer: HeldAnswer): Promise<void> {
    const state = await this.#land(profile, answer)
    await this.#mutate(profile, (file) => {
      const run = file.runs.find((r) => r.id === answer.exec_id)
      if (run) run.delivery_outcome = state
      const rest = (file.held ?? []).filter((h) => h.key !== answer.key)
      if (state === "held") rest.push(answer)
      if (rest.length > 0) file.held = rest
      else delete file.held
    })
  }

  async #land(profile: string, answer: HeldAnswer): Promise<"delivered" | "held" | "failed"> {
    try {
      const chat = await this.#hostStore.routineChat(profile, answer.ref, this.#clock.now())
      const written = await this.#supervisor.appendRoutineRow(profile, chat.session, {
        key: answer.key,
        jobId: answer.job_id,
        run: answer.run,
        name: answer.name,
        text: answer.text,
      })
      if (written === "busy") {
        return this.#clock.now() - answer.at > MAX_HELD_MS ? "failed" : "held"
      }
      if (written === "written")
        await this.#hostStore.touchChat(profile, chat.chatId, this.#clock.now())
      return "delivered"
    } catch (err) {
      console.warn("[gots] couldn't write a routine's answer into its chat:", err)
      return "failed"
    }
  }

  /** Writes every held answer whose chat is free now. */
  async #drainHeld(profile: string): Promise<void> {
    const held = (await this.#readFile(profile)).held ?? []
    for (const answer of held) await this.#deliver(profile, answer)
  }

  async tick(): Promise<void> {
    if (this.#stopped) return
    const now = this.#clock.now()
    for (const profile of await this.#profiles()) {
      await this.#drainHeld(profile)
      const file = await this.#readFile(profile)
      for (const job of file.jobs) {
        if (!job.enabled || !job.next_run_at) continue
        const dueMs = Date.parse(job.next_run_at)
        if (Number.isNaN(dueMs) || dueMs > now) continue

        const jobKey = `${profile}\0${job.id}`
        if (this.#activeByJob.has(jobKey) || job.state === "running") {
          // Overlap skips this tick without queuing a duplicate run.
          continue
        }

        if (now - dueMs > MISSED_WINDOW_MS) {
          // Missed by more than 2 hours: skip and advance to the next future slot.
          await this.#mutate(profile, (freshFile) => {
            const target = freshFile.jobs.find((j) => j.id === job.id)
            if (!target) return
            const nextMs = computeNextRunAt(target.schedule, now, this.#timeZone)
            target.next_run_at = nextMs !== null ? new Date(nextMs).toISOString() : null
            if (nextMs === null) {
              target.enabled = false
              target.state = "completed"
            }
          })
          continue
        }

        await this.#claimAndLaunch(profile, job, true)
      }
    }
  }

  async #claimAndLaunch(
    profile: string,
    jobSnapshot: RoutineJobRecord,
    advanceSchedule: boolean,
  ): Promise<void> {
    const jobKey = `${profile}\0${jobSnapshot.id}`
    const now = this.#clock.now()
    const nowIso = new Date(now).toISOString()
    const execId = `exec_${randomBytes(8).toString("hex")}`
    const sessionId = `gots-cron-${execId}`

    const claimed = await this.#mutate(profile, (file) => {
      const job = file.jobs.find((j) => j.id === jobSnapshot.id)
      if (!job) return false
      if (job.state === "running") return false
      if (advanceSchedule) {
        const nextMs = computeNextRunAt(job.schedule, now, this.#timeZone)
        job.next_run_at = nextMs !== null ? new Date(nextMs).toISOString() : null
        if (job.schedule.kind === "once") {
          job.enabled = false
        }
      }
      job.state = "running"
      job.last_run_at = nowIso
      file.runs.push({
        id: execId,
        job_id: job.id,
        status: "claimed",
        claimed_at: nowIso,
        started_at: null,
        finished_at: null,
        session_id: sessionId,
        error: null,
      })
      return true
    })
    if (!claimed) return

    this.#activeByJob.add(jobKey)
    if (this.#afterClaimHook) {
      try {
        await this.#afterClaimHook({ profile, jobId: jobSnapshot.id, execId })
      } catch (err) {
        this.#activeByJob.delete(jobKey)
        throw err
      }
    }

    const task = this.#executeRun(
      profile,
      jobSnapshot.id,
      routinePrompt(jobSnapshot.prompt, jobSnapshot.skills ?? []),
      execId,
      sessionId,
      advanceSchedule
        ? {
            next_run_at: jobSnapshot.next_run_at,
            enabled: jobSnapshot.enabled,
            last_run_at: jobSnapshot.last_run_at,
          }
        : undefined,
    ).finally(() => {
      this.#activeByJob.delete(jobKey)
      this.#activeRuns.delete(execId)
    })
    this.#activeRuns.set(execId, task)
  }

  async #executeRun(
    profile: string,
    jobId: string,
    prompt: string,
    execId: string,
    sessionId: string,
    due?: Pick<RoutineJobRecord, "next_run_at" | "enabled" | "last_run_at">,
  ): Promise<void> {
    const startedIso = new Date(this.#clock.now()).toISOString()
    try {
      const { run_id } = await this.#supervisor.startRun({
        profile,
        sessionId,
        prompt,
        idempotencyKey: `cron:${execId}`,
        promptTimeoutMs: this.#approvalTimeoutMs,
      })

      await this.#mutate(profile, (file) => {
        const run = file.runs.find((r) => r.id === execId)
        if (run) {
          run.status = "running"
          run.started_at = startedIso
        }
      })

      const outcome = await this.#supervisor.waitForRun(profile, run_id)
      const finishedIso = new Date(this.#clock.now()).toISOString()
      const timedOutNote = outcome.approvalTimedOut
        ? "An approval or question timed out unanswered and was auto-denied."
        : null
      const ok = outcome.status === "completed" && !outcome.approvalTimedOut
      const errorText = ok
        ? null
        : (timedOutNote ?? outcome.error ?? `Run ended as ${outcome.status}.`)

      let jobName: string | undefined
      const delivery = await this.#mutate(profile, (file) => {
        const run = file.runs.find((r) => r.id === execId)
        if (run) {
          run.status = ok ? "completed" : "failed"
          run.finished_at = finishedIso
          run.error = errorText
        }
        const job = file.jobs.find((j) => j.id === jobId)
        const ref = deliveryRef(job?.deliver)
        const text = (outcome.reply ?? outcome.output).trim()
        const answer: HeldAnswer | undefined =
          job && ok && ref !== null && text && text !== SILENT
            ? {
                key: `${jobId}:${sessionId}`,
                job_id: jobId,
                exec_id: execId,
                run: sessionId,
                name: job.name,
                ref,
                text,
                at: this.#clock.now(),
              }
            : undefined
        if (job) {
          job.state = !job.enabled
            ? job.next_run_at
              ? "paused"
              : "completed"
            : ok
              ? "scheduled"
              : "error"
          job.last_status = ok ? "ok" : "error"
          if (errorText) {
            job.last_error = errorText
            job.failure_streak += 1
          } else {
            job.last_error = undefined
            job.failure_streak = 0
          }
          jobName = job.name
        }
        return answer
      })
      if (!ok) this.#failed(profile, jobId, jobName)
      if (delivery) await this.#deliver(profile, delivery)
    } catch (err) {
      if (due && err instanceof RunError && err.status === 429) {
        // The host is busy: put the slot back so a later tick runs it within the missed window.
        await this.#mutate(profile, (file) => {
          file.runs = file.runs.filter((r) => r.id !== execId)
          const job = file.jobs.find((j) => j.id === jobId)
          if (!job) return
          job.next_run_at = due.next_run_at
          job.enabled = due.enabled
          job.last_run_at = due.last_run_at
          job.state = "scheduled"
        })
        return
      }
      const finishedIso = new Date(this.#clock.now()).toISOString()
      const errorText = err instanceof Error ? err.message : String(err)
      let failedName: string | undefined
      await this.#mutate(profile, (file) => {
        const run = file.runs.find((r) => r.id === execId)
        if (run) {
          run.status = "failed"
          run.finished_at = finishedIso
          run.error = errorText
        }
        const job = file.jobs.find((j) => j.id === jobId)
        if (job) {
          job.state = !job.enabled ? (job.next_run_at ? "paused" : "completed") : "error"
          job.last_status = "error"
          job.last_error = errorText
          job.failure_streak += 1
          failedName = job.name
        }
      })
      this.#failed(profile, jobId, failedName)
    }
  }
}

export { ScheduleError }
