import { randomBytes, randomUUID } from "node:crypto"
import type {
  Agent,
  AgentEvent,
  AgentTurnHandle,
  PermissionMode,
  TurnCallbacks,
} from "../agents/types.ts"
import {
  DEFAULT_MAX_CLIENT_QUEUE,
  DEFAULT_MAX_OPEN_STREAMS,
  DEFAULT_MAX_RUNNING_AGENTS,
  InvalidRunInputError,
  UnsupportedAttachmentError,
  isTerminalEventName,
  isTerminalRunStatus,
  pageTranscriptRows,
  parseRunInput,
  titleFromOpener,
  type ApprovalChoice,
  type Clock,
  type GotsRunEvent,
  type LiveRunsPayload,
  type PendingApproval,
  type PendingClarify,
  type PendingControl,
  type RoutineNote,
  type RunMeta,
  type RunStatus,
  type SessionMeta,
  type TranscriptRow,
  type Usage,
} from "../model/runs.ts"
import { memoryInstructions } from "../profile/files.ts"
import { existingAttachmentsDir } from "../media/attachments.ts"
import { ProjectError, type ProjectStore } from "../projects/store.ts"
import { turnInstructions } from "../prompts/gots.ts"
import { approvalBody, flatten, paragraphOf, questionBody } from "../push/notice.ts"
import { ensurePrivateDir, readProcessStartId } from "../store/fs.ts"
import { HostStore } from "../store/host-store.ts"
import { HelperStore, type HelperRow } from "./helpers.ts"
import { JobStore, lostJobsText, type JobDetail, type JobRow } from "./jobs.ts"
import { QueueStore, type QueuedAttachment, type QueuedItem } from "./queue.ts"
import { RunStore } from "./store.ts"

export class RunError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code: string) {
    super(message)
    this.name = "RunError"
    this.status = status
    this.code = code
  }
}

export interface RunOutcome {
  status: RunStatus
  output: string
  /** The turn's last message: its words after the last tool call, what a routine delivers. */
  reply?: string
  error?: string
  approvalTimedOut: boolean
}

interface PendingWaiter<T> {
  promptId: string
  generation: number
  control: PendingControl
  questionCount?: number
  settled: boolean
  timeoutTimer?: ReturnType<typeof setTimeout>
  resolve: (value: T) => void
}

interface StreamSubscriber {
  queue: GotsRunEvent[]
  closed: boolean
  wake?: () => void
}

interface ActiveRun {
  meta: RunMeta
  events: GotsRunEvent[]
  nextSeq: number
  nextGeneration: number
  pendingText: string
  pendingReasoning: string
  emittedAssistantRow: boolean
  pendingApprovals: Map<string, PendingWaiter<ApprovalChoice>>
  pendingClarifies: Map<string, PendingWaiter<string | null>>
  /** When set, an unanswered approval or question is settled on its own after this long. */
  promptTimeoutMs?: number
  approvalTimedOut: boolean
  stopping: boolean
  terminalEmitted: boolean
  terminalEventEmitted: boolean
  handle?: AgentTurnHandle
  subscribers: Set<StreamSubscriber>
  resolveOutcome: (outcome: RunOutcome) => void
  outcome: Promise<RunOutcome>
}

type TurnWorkspace = Awaited<ReturnType<ProjectStore["resolveTurnWorkspace"]>>

/** A run just opened, as whoever puts an agent to work on it needs it. */
interface OpenRun {
  callbacks: TurnCallbacks
  /** Ends the run with the agent's turn. */
  attach(handle: AgentTurnHandle): void
  /** Ends the run where the agent's turn couldn't start. */
  fail(err: unknown): Promise<void>
}

export interface RunSnapshotResponse {
  run_id: string
  session_id: string
  status: RunStatus
  output: string
  usage: Usage
  pending_controls: PendingControl[]
  approval?: PendingApproval
  clarify?: PendingClarify
  error?: string
}

export interface RunSupervisorOptions {
  hostStore: HostStore
  runStore: RunStore
  queueStore?: QueueStore
  projectStore?: ProjectStore
  agents: Partial<Record<"claude" | "codex", Agent>>
  clock: Clock
  maxRunningAgents?: number
  maxOpenStreams?: number
  maxClientQueue?: number
  /**
   * Told when a run has news for the user's devices: a wait, a plan, a reply or a failure. Called
   * once the frame is written, and never awaited, so a slow push never holds a run up.
   */
  onNotice?: (notice: RunNotice) => void
}

/** Something a run did that a closed app should hear about (see `push/service.ts`). */
export interface RunNotice {
  profile: string
  sessionId: string
  kind: "approval" | "question" | "plan" | "run_done" | "run_failed"
  body?: string
  /** The session works in a project, so its news is Code's rather than Chats'. */
  project: boolean
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"
  }
}

async function killPidGracefully(pid: number): Promise<void> {
  if (!isPidAlive(pid)) return
  try {
    process.kill(pid, "SIGTERM")
  } catch {
    return
  }
  const deadline = Date.now() + 1500
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return
    await new Promise((r) => setTimeout(r, 50))
  }
  try {
    process.kill(pid, "SIGKILL")
  } catch {
    // Already dead.
  }
}

function clearPromptTimer(waiter: { timeoutTimer?: ReturnType<typeof setTimeout> }): void {
  if (waiter.timeoutTimer) {
    clearTimeout(waiter.timeoutTimer)
    waiter.timeoutTimer = undefined
  }
}

function newRunId(): string {
  return `run_${randomBytes(16).toString("hex")}`
}

function sessionKey(profile: string, sessionId: string): string {
  return `${profile}\0${sessionId}`
}

function runKey(profile: string, runId: string): string {
  return `${profile}\0${runId}`
}

/** The mark both chat screens draw as a routine's own message (`app/src/lib/routine-message.ts`). */
export const ROUTINE_KIND = "routine_message"
/** How much of one routine answer the next turn's prompt carries. */
const MAX_NOTE_CHARS = 4000

/**
 * The prompt Claude Code is given: routine answers that landed in this chat since its last turn, then
 * what the user asked. The transcript keeps the user's words alone; the agent's own session never
 * saw those rows, so without this "tell me more about that" would have nothing to refer to.
 */
export function withRoutineNotes(prompt: string, notes: RoutineNote[]): string {
  if (notes.length === 0) return prompt
  const posted = notes
    .map(
      (note) =>
        `Your scheduled routine "${note.name}" posted this message in this chat:\n\n${note.text}`,
    )
    .join("\n\n---\n\n")
  return `${posted}\n\n---\n\nThe user now says:\n\n${prompt}`
}

/**
 * Appended to every turn's system prompt: how a reply shows the user a file, in the app's
 * `MEDIA:<path>` grammar (`app/src/lib/media-parts.ts`), and which files the host can serve.
 * Fixed text, so a warm session and the prompt cache hold across turns.
 */
export const MEDIA_INSTRUCTIONS =
  "To show the user a file in the Gots app (an image, chart, page, PDF, report or recording), " +
  "name it in your reply as MEDIA: and its absolute path, such as MEDIA:/home/me/app/shots/home.png. " +
  "The app draws or opens it from there. It can open files in this session's folders, the project " +
  "folders and the files the user attached; a path anywhere else, or a relative one, shows nothing."

const TODO_TOOLS = new Set(["todo_list", "todo"])
const TODO_STATUSES = new Set(["pending", "in_progress", "completed", "cancelled"])

export class RunSupervisor {
  #hostStore: HostStore
  #runStore: RunStore
  #queueStore: QueueStore
  #projectStore?: ProjectStore
  #agents: Partial<Record<"claude" | "codex", Agent>>
  #clock: Clock
  #maxRunningAgents: number
  #maxOpenStreams: number
  #maxClientQueue: number
  #onNotice?: (notice: RunNotice) => void

  #activeByRun = new Map<string, ActiveRun>()
  #activeBySession = new Map<string, ActiveRun>()
  #startingByIdempotency = new Map<string, Promise<{ run_id: string }>>()
  #idempotencyCache = new Map<string, string>()
  #reservedSessions = new Set<string>()
  #reservedSlots = 0
  #endedByProfile = new Map<string, Map<string, number>>()
  #recentOutcomes = new Map<string, RunOutcome>()
  #dispatching = new Set<string>()
  #openStreams = 0
  #helpers: HelperStore
  #jobs: JobStore

  constructor(options: RunSupervisorOptions) {
    this.#hostStore = options.hostStore
    this.#runStore = options.runStore
    this.#queueStore = options.queueStore ?? new QueueStore(options.runStore.home, options.clock)
    this.#projectStore = options.projectStore
    this.#agents = options.agents
    this.#clock = options.clock
    this.#maxRunningAgents = options.maxRunningAgents ?? DEFAULT_MAX_RUNNING_AGENTS
    this.#maxOpenStreams = options.maxOpenStreams ?? DEFAULT_MAX_OPEN_STREAMS
    this.#maxClientQueue = options.maxClientQueue ?? DEFAULT_MAX_CLIENT_QUEUE
    this.#helpers = new HelperStore(options.runStore, options.clock)
    this.#jobs = new JobStore(options.runStore.home, options.clock)
    for (const agent of Object.values(options.agents)) {
      agent?.setHelperSink?.((profile, sessionId, event) => {
        void this.#helpers.record(profile, sessionId, event)
      })
      agent?.setJobSink?.((profile, sessionId, jobs, lost) => {
        void this.#jobs
          .set(profile, sessionId, jobs)
          .then((before) => (lost ? this.#tellLostJobs(profile, sessionId, before) : undefined))
          .catch((err) => console.error("[gots] couldn't record a chat's background jobs:", err))
      })
      agent?.setOwnTurnOpener?.((profile, sessionId, notice) =>
        this.#openOwnTurn(profile, sessionId, notice),
      )
    }
    this.#onNotice = options.onNotice
  }

  /** The helpers a chat's turns set to work, as `GET sessions/{id}/agents` lists them. */
  async listHelpers(profile: string, sessionId: string): Promise<HelperRow[]> {
    await this.#helpers.settled()
    return this.#helpers.list(profile, sessionId)
  }

  /** A running background job with the end of its output, for its open view. */
  async readJobOutput(profile: string, sessionId: string, jobId: string): Promise<JobDetail> {
    const job = this.#jobs.running(profile)[sessionId]?.find((one) => one.id === jobId)
    if (!job) throw new RunError("Job not found.", 404, "job_not_found")
    const profileCfg = await this.#hostStore.getProfile(profile)
    if (!profileCfg) throw new RunError("Profile not found.", 404, "not_found")
    const agent = this.#agents[profileCfg.agent]
    const tail = await agent?.readJobOutput?.(profile, sessionId, jobId)
    if (!tail) throw new RunError("That job's output is not available.", 404, "job_not_found")
    return {
      object: "gots.job",
      session_id: sessionId,
      id: job.id,
      description: job.description,
      started_at: job.started_at,
      status: "running",
      output: tail.output,
      total_bytes: tail.totalBytes,
      truncated: tail.truncated,
    }
  }

  /** Says in the chat which jobs went with Claude Code, once for each list of them. */
  async #tellLostJobs(profile: string, sessionId: string, jobs: JobRow[]): Promise<void> {
    if (jobs.length === 0) return
    const ids = jobs.map((job) => job.id)
    const rows = await this.#runStore.readRows(profile, sessionId)
    const told = rows.some((row) => {
      const lost = row.display_metadata?.lost_jobs
      return Array.isArray(lost) && ids.every((id) => lost.includes(id))
    })
    if (told) return
    await this.#runStore.appendRow(profile, sessionId, {
      role: "assistant",
      content: lostJobsText(jobs),
      finish_reason: "stop",
      display_metadata: { lost_jobs: ids },
    })
    this.#recordEnded(profile, sessionId, this.#clock.now())
  }

  #notice(notice: RunNotice): void {
    if (!this.#onNotice) return
    try {
      this.#onNotice(notice)
    } catch (err) {
      console.error("[gots] failed to hand a notice on:", err)
    }
  }

  #recordEnded(profile: string, sessionId: string, atMs: number): void {
    let map = this.#endedByProfile.get(profile)
    if (!map) {
      map = new Map()
      this.#endedByProfile.set(profile, map)
    }
    const prev = map.get(sessionId) ?? 0
    if (atMs >= prev) map.set(sessionId, atMs)
  }

  async #profiles(): Promise<string[]> {
    const config = await this.#hostStore.readConfig()
    if (!config || config.profiles.length === 0) return ["default"]
    return config.profiles.map((p) => p.name)
  }

  async recoverOnStartup(): Promise<void> {
    const profiles = await this.#profiles()
    for (const profile of profiles) {
      const savedKeys = await this.#runStore.listIdempotencyKeys(profile)
      for (const [k, rid] of Object.entries(savedKeys)) {
        this.#idempotencyCache.set(runKey(profile, k), rid)
      }
      const metas = await this.#runStore.repairAndListRuns(profile)
      for (const meta of metas) {
        if (isTerminalRunStatus(meta.status)) {
          if (meta.endedAt) this.#recordEnded(profile, meta.sessionId, meta.endedAt)
          continue
        }
        // In-flight run from a prior crashed/restarted service: verify child PID identity before killing.
        if (meta.childPid && meta.childPidStart) {
          const currentStart = await readProcessStartId(meta.childPid)
          if (currentStart !== null && currentStart === meta.childPidStart) {
            await killPidGracefully(meta.childPid)
          }
        }
        const now = this.#clock.now()
        let existingEvents: GotsRunEvent[] = []
        try {
          existingEvents = await this.#runStore.readEvents(profile, meta.runId)
        } catch (err) {
          console.warn(`[gots] could not read events for interrupted run ${meta.runId}:`, err)
        }
        let totalOutput = ""
        let tailText = ""
        for (const ev of existingEvents) {
          if (ev.event === "message.delta") {
            totalOutput += ev.delta
            tailText += ev.delta
          } else if (ev.event === "tool.started") {
            // Prior text was already flushed into rows.jsonl with the tool call row.
            tailText = ""
          }
        }
        const finalOutput = totalOutput || meta.output
        const nextSeq =
          existingEvents.length > 0 ? existingEvents[existingEvents.length - 1].seq + 1 : 0
        const interruptedEvent: GotsRunEvent = {
          event: "run.interrupted",
          run_id: meta.runId,
          seq: nextSeq,
          timestamp: now / 1000,
          output: finalOutput,
          error: "Service restarted while this turn was running.",
          interrupted: true,
        }
        await this.#runStore.appendEvents(profile, meta.runId, [interruptedEvent])
        await this.#runStore.appendRow(profile, meta.sessionId, {
          role: "assistant",
          content: tailText || "Turn interrupted by service restart.",
          finish_reason: "interrupted",
        })
        const updated: RunMeta = {
          ...meta,
          status: "interrupted",
          output: finalOutput,
          error: "Service restarted while this turn was running.",
          childPid: undefined,
          childPidStart: undefined,
          endedAt: now,
          lastSeq: nextSeq,
        }
        await this.#runStore.writeRunMeta(profile, updated)
        await this.#queueStore.setPaused(profile, meta.sessionId, true)
        this.#recordEnded(profile, meta.sessionId, now)
      }
    }
    for (const profile of profiles) {
      try {
        for (const [sessionId, jobs] of Object.entries(await this.#jobs.leftBehind(profile))) {
          await this.#tellLostJobs(profile, sessionId, jobs)
        }
        await this.#jobs.forgetLeftBehind(profile)
      } catch (err) {
        // A list that can't be read is no reason for the service not to start.
        console.warn(`[gots] couldn't account for ${profile}'s background jobs:`, err)
      }
    }
    await this.pruneOldEvents()
    await this.#sweepWaitingQueues()
  }

  async pruneOldEvents(): Promise<number> {
    return this.#runStore.pruneOldEvents(await this.#profiles())
  }

  #pushToSubscribers(active: ActiveRun, event: GotsRunEvent): void {
    for (const sub of [...active.subscribers]) {
      if (sub.closed) {
        active.subscribers.delete(sub)
        continue
      }
      if (sub.queue.length >= this.#maxClientQueue) {
        // Drop slow clients so they reconnect cleanly with last_seq.
        sub.closed = true
        sub.queue = []
        active.subscribers.delete(sub)
        sub.wake?.()
        continue
      }
      sub.queue.push(event)
      sub.wake?.()
    }
  }

  async #emit(active: ActiveRun, payload: Record<string, unknown>): Promise<GotsRunEvent> {
    const seq = active.nextSeq++
    const event = {
      ...payload,
      run_id: active.meta.runId,
      seq,
      timestamp: this.#clock.now() / 1000,
    } as GotsRunEvent
    active.meta.lastSeq = seq
    // Write before sending so a reconnect with last_seq never misses an emitted frame.
    await this.#runStore.appendEvents(active.meta.profile, active.meta.runId, [event])
    active.events.push(event)
    if (isTerminalEventName(event.event)) {
      active.terminalEventEmitted = true
    }
    this.#pushToSubscribers(active, event)
    return event
  }

  #pendingControlsOf(active: ActiveRun): PendingControl[] {
    const out: PendingControl[] = []
    for (const waiter of active.pendingApprovals.values()) {
      if (!waiter.settled) out.push(waiter.control)
    }
    for (const waiter of active.pendingClarifies.values()) {
      if (!waiter.settled) out.push(waiter.control)
    }
    return out
  }

  #settleWaitersOnStop(active: ActiveRun): Promise<void> {
    const tasks: Promise<unknown>[] = []
    for (const waiter of [...active.pendingApprovals.values()]) {
      if (waiter.settled) continue
      waiter.settled = true
      clearPromptTimer(waiter)
      active.pendingApprovals.delete(waiter.promptId)
      tasks.push(
        this.#emit(active, {
          event: "approval.settled",
          prompt_id: waiter.promptId,
          execution_generation: waiter.generation,
          choice: "cancelled",
        }).catch((err) => {
          console.error("[gots] failed to emit approval.settled:", err)
        }),
      )
      waiter.resolve("deny")
    }
    for (const waiter of [...active.pendingClarifies.values()]) {
      if (waiter.settled) continue
      waiter.settled = true
      clearPromptTimer(waiter)
      active.pendingClarifies.delete(waiter.promptId)
      tasks.push(
        this.#emit(active, {
          event: "clarify.settled",
          prompt_id: waiter.promptId,
          execution_generation: waiter.generation,
          cancelled: true,
        }).catch((err) => {
          console.error("[gots] failed to emit clarify.settled:", err)
        }),
      )
      waiter.resolve(null)
    }
    return Promise.all(tasks).then(() => undefined)
  }

  /**
   * Settles one waiting approval (deny) or question (no answer) once the run's prompt timeout
   * passes. Each prompt keeps its own timer, so other prompts of the same run keep waiting.
   */
  #armPromptTimeout(
    active: ActiveRun,
    waiter: PendingWaiter<ApprovalChoice> | PendingWaiter<string | null>,
    kind: "approval" | "clarify",
  ): void {
    const ms = active.promptTimeoutMs
    if (!ms || ms <= 0) return
    const { profile, sessionId } = active.meta
    waiter.timeoutTimer = setTimeout(() => {
      waiter.timeoutTimer = undefined
      if (waiter.settled || active.terminalEmitted) return
      waiter.settled = true
      active.approvalTimedOut = true
      if (kind === "approval") active.pendingApprovals.delete(waiter.promptId)
      else active.pendingClarifies.delete(waiter.promptId)
      if (active.pendingApprovals.size === 0 && active.pendingClarifies.size === 0) {
        active.meta.status = "running"
      }
      const note =
        kind === "approval"
          ? "Approval timed out and was auto-denied."
          : "Question timed out without an answer."
      void this.#runStore
        .writeRunMeta(profile, active.meta)
        .then(() =>
          this.#runStore.appendRow(profile, sessionId, {
            role: "assistant",
            content: note,
            finish_reason: "stop",
          }),
        )
        .then(() =>
          this.#emit(
            active,
            kind === "approval"
              ? {
                  event: "approval.settled",
                  prompt_id: waiter.promptId,
                  execution_generation: waiter.generation,
                  choice: "timeout",
                }
              : {
                  event: "clarify.settled",
                  prompt_id: waiter.promptId,
                  execution_generation: waiter.generation,
                  cancelled: true,
                },
          ),
        )
        .catch((err) => {
          console.error("[gots] failed to record prompt timeout:", err)
        })
        .finally(() => {
          if (kind === "approval") (waiter as PendingWaiter<ApprovalChoice>).resolve("deny")
          else (waiter as PendingWaiter<string | null>).resolve(null)
        })
    }, ms)
    waiter.timeoutTimer.unref?.()
  }

  /** The user closed this session: nothing it left running goes on in a folder that is going. */
  endChat(profile: string, sessionId: string): void {
    for (const agent of Object.values(this.#agents)) agent?.endChat?.(profile, sessionId)
  }

  /** True while a turn is running or starting for this session. */
  isSessionActive(profile: string, sessionId: string): boolean {
    const key = sessionKey(profile, sessionId)
    return this.#activeBySession.has(key) || this.#reservedSessions.has(key)
  }

  startRun(options: {
    profile: string
    sessionId: string
    prompt: string
    idempotencyKey?: string
    model?: string
    /** Settle unanswered approvals (deny) and questions (no answer) after this long. */
    promptTimeoutMs?: number
  }): Promise<{ run_id: string }> {
    const { profile, sessionId, prompt, idempotencyKey, model, promptTimeoutMs } = options
    const idemKey = idempotencyKey ? runKey(profile, idempotencyKey) : undefined

    // Claim idempotency, session, and concurrency slot synchronously before any await.
    if (idemKey) {
      const inflight = this.#startingByIdempotency.get(idemKey)
      if (inflight) return inflight
      const cached = this.#idempotencyCache.get(idemKey)
      if (cached) return Promise.resolve({ run_id: cached })
    }

    const sKey = sessionKey(profile, sessionId)
    if (this.#activeBySession.has(sKey) || this.#reservedSessions.has(sKey)) {
      return Promise.reject(
        new RunError("A turn is already running for this session.", 409, "session_busy"),
      )
    }
    if (this.#activeByRun.size + this.#reservedSlots >= this.#maxRunningAgents) {
      return Promise.reject(
        new RunError("Too many active runs on this host.", 429, "too_many_runs"),
      )
    }

    this.#reservedSessions.add(sKey)
    this.#reservedSlots += 1
    let reservationHeld = true
    const releaseReservation = () => {
      if (!reservationHeld) return
      reservationHeld = false
      this.#reservedSessions.delete(sKey)
      this.#reservedSlots = Math.max(0, this.#reservedSlots - 1)
    }

    const task = (async (): Promise<{ run_id: string }> => {
      try {
        if (idempotencyKey && idemKey) {
          const existing = await this.#runStore.getIdempotencyRun(profile, idempotencyKey)
          if (existing) {
            this.#idempotencyCache.set(idemKey, existing)
            return { run_id: existing }
          }
        }

        const profileCfg = await this.#hostStore.getProfile(profile)
        if (!profileCfg) {
          throw new RunError("Profile not found.", 404, "not_found")
        }
        const agent = this.#agents[profileCfg.agent]
        if (!agent) {
          throw new RunError(
            `Agent ${profileCfg.agent} is not available.`,
            503,
            "agent_unavailable",
          )
        }

        let workspace: TurnWorkspace = null
        if (this.#projectStore) {
          try {
            workspace = await this.#projectStore.resolveTurnWorkspace(profile, sessionId)
            // A new turn answers a waiting plan.
            if (workspace) await this.#projectStore.setPlanPending(profile, sessionId, false)
          } catch (err) {
            if (err instanceof ProjectError) {
              throw new RunError(err.message, err.status, err.code)
            }
            throw err
          }
        }

        // The bot's own CLAUDE.md, from its profile's Memory tile; Claude Code reads the user one itself.
        const memory =
          profileCfg.agent === "claude"
            ? await memoryInstructions(this.#runStore.home, profile)
            : ""
        const runId = newRunId()
        const cwd = workspace?.cwd ?? (await this.#runStore.ensureChatWorkDir(sessionId))
        // The files the user attached to this session are read like the worktree's own.
        const attached = await existingAttachmentsDir(this.#runStore.home, profile, sessionId)
        const additionalDirectories = [
          ...(workspace?.additionalDirectories ?? []),
          ...(attached ? [attached] : []),
        ]
        const instructions = await this.#instructionsFor(workspace, memory)
        const sessionMeta = await this.#runStore.ensureSessionMeta(
          profile,
          sessionId,
          titleFromOpener(prompt),
        )
        const notes = await this.#runStore.takeRoutineNotes(profile, sessionId)
        const agentPrompt = withRoutineNotes(prompt, notes)

        const run = await this.#openRun({
          profile,
          sessionId,
          runId,
          firstRow: { role: "user", content: prompt },
          workspace,
          idempotencyKey,
          promptTimeoutMs,
          onRegistered: releaseReservation,
        })
        let handle: AgentTurnHandle
        try {
          handle = agent.startTurn(
            {
              profile,
              sessionId,
              runId,
              cwd,
              prompt: agentPrompt,
              resumeSessionId: sessionMeta.agentSessionId,
              model,
              ...(additionalDirectories.length ? { additionalDirectories } : {}),
              ...(workspace ? { mode: workspace.mode } : {}),
              // The body's own `instructions` carry Hermes's tool hints and stay unused; the
              // host builds the prompt in its own words, for Claude Code.
              instructions,
            },
            run.callbacks,
          )
        } catch (err) {
          await run.fail(err)
          return { run_id: runId }
        }
        run.attach(handle)
        return { run_id: runId }
      } finally {
        releaseReservation()
        if (idemKey) {
          this.#startingByIdempotency.delete(idemKey)
        }
      }
    })()

    if (idemKey) {
      this.#startingByIdempotency.set(idemKey, task)
    }
    return task
  }

  /**
   * The prompt a turn is told: the base prompt and plan shape, the bot's memory, then the
   * workspace's facts last. A chat outside a project keeps only its memory and how to show a file.
   */
  async #instructionsFor(workspace: TurnWorkspace, memory: string): Promise<string> {
    if (!workspace) {
      return [memory, MEDIA_INSTRUCTIONS].filter(Boolean).join("\n\n")
    }
    await ensurePrivateDir(workspace.prompt.filesDir)
    return turnInstructions(workspace.prompt, memory)
  }

  /**
   * Opens a run for a turn the agent started by itself. It takes no part in the running limit: the
   * agent is already at work, and refusing it would only lose what it says.
   */
  async #openOwnTurn(
    profile: string,
    sessionId: string,
    notice: string,
  ): Promise<(OpenRun & { mode?: PermissionMode }) | undefined> {
    if (this.isSessionActive(profile, sessionId)) return undefined
    const sKey = sessionKey(profile, sessionId)
    this.#reservedSessions.add(sKey)
    try {
      const workspace = (await this.#projectStore?.resolveTurnWorkspace(profile, sessionId)) ?? null
      const run = await this.#openRun({
        profile,
        sessionId,
        runId: newRunId(),
        firstRow: { role: "user", content: notice },
        workspace,
        onRegistered: () => this.#reservedSessions.delete(sKey),
      })
      return { ...run, ...(workspace ? { mode: workspace.mode } : {}) }
    } finally {
      this.#reservedSessions.delete(sKey)
    }
  }

  /**
   * Opens a run on a chat: makes it the chat's live turn, writes the row the turn starts from, and
   * hands back how the agent reports to it. Whoever calls it says what the agent is to do.
   */
  async #openRun(options: {
    profile: string
    sessionId: string
    runId: string
    firstRow: Parameters<RunStore["appendRow"]>[2]
    workspace: TurnWorkspace
    idempotencyKey?: string
    promptTimeoutMs?: number
    /** Called in the same tick the run becomes the chat's live turn. */
    onRegistered: () => void
  }): Promise<OpenRun> {
    const {
      profile,
      sessionId,
      runId,
      firstRow,
      workspace,
      idempotencyKey,
      promptTimeoutMs,
      onRegistered,
    } = options
    const sKey = sessionKey(profile, sessionId)
    const now = this.#clock.now()
    const meta: RunMeta = {
      schema: 1,
      runId,
      profile,
      sessionId,
      status: "running",
      output: "",
      ...(idempotencyKey ? { idempotencyKey } : {}),
      startedAt: now,
      lastSeq: -1,
    }

    let resolveOutcome!: (outcome: RunOutcome) => void
    const outcome = new Promise<RunOutcome>((resolve) => {
      resolveOutcome = resolve
    })

    const active: ActiveRun = {
      meta,
      events: [],
      nextSeq: 0,
      nextGeneration: 1,
      pendingText: "",
      pendingReasoning: "",
      emittedAssistantRow: false,
      pendingApprovals: new Map(),
      pendingClarifies: new Map(),
      promptTimeoutMs,
      approvalTimedOut: false,
      stopping: false,
      terminalEmitted: false,
      terminalEventEmitted: false,
      subscribers: new Set(),
      resolveOutcome,
      outcome,
    }

    // Transfer reservation to active maps synchronously without any intervening await.
    this.#activeByRun.set(runKey(profile, runId), active)
    this.#activeBySession.set(sKey, active)
    onRegistered()

    try {
      await this.#runStore.writeRunMeta(profile, meta)
      if (idempotencyKey) {
        await this.#runStore.setIdempotencyRun(profile, idempotencyKey, runId)
      }
      await this.#runStore.appendRow(profile, sessionId, firstRow)
      await this.#queueStore.setPaused(profile, sessionId, false)
      if (idempotencyKey) {
        this.#idempotencyCache.set(runKey(profile, idempotencyKey), runId)
      }
    } catch (err) {
      this.#activeByRun.delete(runKey(profile, runId))
      this.#activeBySession.delete(sKey)
      throw err
    }

    const finishTerminal = async (
      status: "completed" | "failed" | "cancelled" | "interrupted",
      eventName: "run.completed" | "run.failed" | "run.cancelled" | "run.interrupted",
      extra: { output?: string; error?: string; usage?: Usage; agentSessionId?: string },
    ) => {
      if (active.terminalEmitted) return
      active.terminalEmitted = true
      const finalOutput = extra.output ?? active.meta.output
      let finalReply: string | undefined
      active.meta.output = finalOutput
      active.meta.status = status
      if (extra.error) active.meta.error = extra.error
      if (extra.usage) active.meta.usage = extra.usage
      active.meta.childPid = undefined
      active.meta.childPidStart = undefined
      active.meta.endedAt = this.#clock.now()
      this.#recordEnded(profile, sessionId, active.meta.endedAt)
      try {
        await this.#settleWaitersOnStop(active)
        if (extra.agentSessionId) {
          await this.#runStore.setAgentSessionId(profile, sessionId, extra.agentSessionId)
        }

        if (status === "failed") {
          await this.#runStore.appendRow(profile, sessionId, {
            role: "assistant",
            content: extra.error || "The agent failed to finish this reply.",
            display_kind: "failed_turn",
          })
        } else {
          const tailText =
            active.pendingText ||
            (!active.emittedAssistantRow && status !== "cancelled" ? finalOutput : "")
          finalReply = tailText
          const shouldWriteAssistant =
            tailText.length > 0 ||
            active.pendingReasoning.length > 0 ||
            active.emittedAssistantRow ||
            status !== "completed"
          if (shouldWriteAssistant) {
            await this.#runStore.appendRow(profile, sessionId, {
              role: "assistant",
              content: tailText,
              ...(active.pendingReasoning ? { reasoning: active.pendingReasoning } : {}),
              finish_reason:
                status === "completed"
                  ? "stop"
                  : status === "cancelled"
                    ? "cancelled"
                    : "interrupted",
            })
            active.pendingText = ""
            active.pendingReasoning = ""
          }
        }

        if (status !== "completed") {
          await this.#queueStore.setPaused(profile, sessionId, true)
        } else if (workspace?.mode === "plan" && this.#projectStore) {
          // A finished plan-mode turn leaves its plan waiting for the user.
          await this.#projectStore.setPlanPending(profile, sessionId, true)
        }
        await this.#runStore.writeRunMeta(profile, active.meta)
        await this.#emit(active, {
          event: eventName,
          output: finalOutput,
          ...(extra.error ? { error: extra.error } : {}),
          ...(extra.usage ? { usage: extra.usage } : {}),
          completed: status === "completed",
          interrupted: status === "interrupted",
        })
        // A reply, a plan waiting for review or a failure is news; a run the reader stopped
        // is not, since what it said is where they left it.
        if (status === "completed") {
          const plan = workspace?.mode === "plan" && this.#projectStore !== undefined
          this.#notice({
            profile,
            sessionId,
            kind: plan ? "plan" : "run_done",
            ...(plan ? {} : { body: paragraphOf(finalOutput) }),
            project: workspace !== null,
          })
        } else if (status === "failed") {
          this.#notice({
            profile,
            sessionId,
            kind: "run_failed",
            ...(extra.error ? { body: flatten(extra.error) || undefined } : {}),
            project: workspace !== null,
          })
        }
      } catch (err) {
        console.error("[gots] failed to finalize run:", err)
      } finally {
        active.terminalEventEmitted = true
        for (const sub of [...active.subscribers]) {
          sub.wake?.()
        }
        const runOutcome: RunOutcome = {
          status,
          output: finalOutput,
          ...(finalReply !== undefined ? { reply: finalReply } : {}),
          ...(extra.error ? { error: extra.error } : {}),
          approvalTimedOut: active.approvalTimedOut,
        }
        const key = runKey(profile, runId)
        this.#recentOutcomes.set(key, runOutcome)
        if (this.#recentOutcomes.size > 200) {
          const oldest = this.#recentOutcomes.keys().next().value
          if (oldest !== undefined) this.#recentOutcomes.delete(oldest)
        }
        this.#activeBySession.delete(sKey)
        this.#activeByRun.delete(key)
        active.resolveOutcome(runOutcome)
        void (async () => {
          if (status === "completed") {
            await this.#dispatchNext(profile, sessionId)
          }
          await this.#sweepWaitingQueues()
        })().catch((err) => {
          console.error("[gots] failed to sweep waiting queues:", err)
        })
      }
    }

    const handleAgentEvent = async (ev: AgentEvent): Promise<void> => {
      if (active.terminalEmitted) return
      switch (ev.type) {
        case "session_id":
          await this.#runStore.setAgentSessionId(profile, sessionId, ev.sessionId)
          return
        case "child_pid":
          active.meta.childPid = ev.pid
          active.meta.childPidStart = (await readProcessStartId(ev.pid)) ?? undefined
          await this.#runStore.writeRunMeta(profile, active.meta)
          return
        case "reasoning":
          active.pendingReasoning = active.pendingReasoning
            ? `${active.pendingReasoning}\n\n${ev.text}`
            : ev.text
          await this.#emit(active, { event: "reasoning.available", text: ev.text })
          return
        case "delta":
          active.pendingText += ev.text
          active.meta.output += ev.text
          await this.#emit(active, { event: "message.delta", delta: ev.text })
          return
        case "tool_started":
          await this.#runStore.appendRow(profile, sessionId, {
            role: "assistant",
            content: active.pendingText,
            tool_calls: [
              {
                id: ev.toolCallId,
                function: {
                  name: ev.tool,
                  arguments: ev.argumentsJson,
                },
              },
            ],
            ...(active.pendingReasoning ? { reasoning: active.pendingReasoning } : {}),
            finish_reason: "tool_calls",
          })
          active.emittedAssistantRow = true
          active.pendingText = ""
          active.pendingReasoning = ""
          await this.#emit(active, {
            event: "tool.started",
            tool: ev.tool,
            tool_call_id: ev.toolCallId,
            ...(ev.preview !== undefined ? { preview: ev.preview } : {}),
          })
          return
        case "tool_batch_started":
          if (ev.calls.length === 0) return
          await this.#runStore.appendRow(profile, sessionId, {
            role: "assistant",
            content: active.pendingText,
            tool_calls: ev.calls.map((call) => ({
              id: call.toolCallId,
              function: {
                name: call.tool,
                arguments: call.argumentsJson,
              },
            })),
            ...(active.pendingReasoning ? { reasoning: active.pendingReasoning } : {}),
            finish_reason: "tool_calls",
          })
          active.emittedAssistantRow = true
          active.pendingText = ""
          active.pendingReasoning = ""
          for (const call of ev.calls) {
            await this.#emit(active, {
              event: "tool.started",
              tool: call.tool,
              tool_call_id: call.toolCallId,
              ...(call.preview !== undefined ? { preview: call.preview } : {}),
            })
          }
          return
        case "tool_completed":
          await this.#runStore.appendRow(profile, sessionId, {
            role: "tool",
            content: ev.result,
            tool_call_id: ev.toolCallId,
          })
          await this.#emit(active, {
            event: "tool.completed",
            tool: ev.tool,
            tool_call_id: ev.toolCallId,
            error: Boolean(ev.error),
            ...(ev.preview !== undefined ? { preview: ev.preview } : {}),
          })
          return
        case "completed":
          await finishTerminal(
            active.stopping ? "cancelled" : "completed",
            active.stopping ? "run.cancelled" : "run.completed",
            { output: ev.output, usage: ev.usage, agentSessionId: ev.sessionId },
          )
          return
        case "cancelled":
          await finishTerminal("cancelled", "run.cancelled", {
            output: ev.output,
            usage: ev.usage,
            agentSessionId: ev.sessionId,
          })
          return
        case "failed":
          if (active.stopping) {
            await finishTerminal("cancelled", "run.cancelled", {
              output: ev.output,
              usage: ev.usage,
              agentSessionId: ev.sessionId,
            })
          } else {
            await finishTerminal("failed", "run.failed", {
              output: ev.output,
              error: ev.error,
              usage: ev.usage,
              agentSessionId: ev.sessionId,
            })
          }
      }
    }

    const callbacks: TurnCallbacks = {
      emit: handleAgentEvent,
      isStopping: () => active.stopping,
      ...(workspace && this.#projectStore
        ? {
            savePlan: (plan: string) => this.#projectStore!.savePlan(profile, sessionId, plan),
          }
        : {}),
      requestApproval: (approvalPrompt) =>
        new Promise<ApprovalChoice>((resolve) => {
          if (active.stopping || active.terminalEmitted) {
            resolve("deny")
            return
          }
          const promptId = randomUUID().replace(/-/g, "")
          const generation = active.nextGeneration++
          const control: PendingApproval = {
            event: "approval.request",
            kind: "approval",
            run_id: runId,
            prompt_id: promptId,
            execution_generation: generation,
            command: approvalPrompt.command,
            ...(approvalPrompt.description ? { description: approvalPrompt.description } : {}),
            choices: approvalPrompt.choices,
          }
          const waiter: PendingWaiter<ApprovalChoice> = {
            promptId,
            generation,
            control,
            settled: false,
            resolve,
          }
          active.pendingApprovals.set(promptId, waiter)
          active.meta.status = "waiting_for_approval"
          this.#armPromptTimeout(active, waiter, "approval")
          void this.#runStore
            .writeRunMeta(profile, active.meta)
            .then(() => {
              if (!waiter.settled && !active.terminalEmitted) {
                return this.#emit(active, control as unknown as Record<string, unknown>).then(
                  () => {
                    this.#notice({
                      profile,
                      sessionId,
                      kind: "approval",
                      body: approvalBody(approvalPrompt.description, approvalPrompt.command),
                      project: workspace !== null,
                    })
                  },
                )
              }
              return undefined
            })
            .catch((err) => {
              console.error("[gots] prompt persistence failed:", err)
            })
        }),
      requestClarify: (clarifyPrompt) =>
        new Promise<string | null>((resolve) => {
          if (active.stopping || active.terminalEmitted) {
            resolve(null)
            return
          }
          const promptId = randomUUID().replace(/-/g, "")
          const generation = active.nextGeneration++
          const control: PendingClarify = {
            event: "clarify.request",
            kind: "clarify",
            run_id: runId,
            prompt_id: promptId,
            execution_generation: generation,
            question: clarifyPrompt.question,
            choices: clarifyPrompt.choices,
            multi_select: clarifyPrompt.multiSelect,
          }
          const waiter: PendingWaiter<string | null> = {
            promptId,
            generation,
            control,
            questionCount: clarifyPrompt.questionCount ?? 1,
            settled: false,
            resolve,
          }
          active.pendingClarifies.set(promptId, waiter)
          active.meta.status = "waiting_for_approval"
          this.#armPromptTimeout(active, waiter, "clarify")
          void this.#runStore
            .writeRunMeta(profile, active.meta)
            .then(() => {
              if (!waiter.settled && !active.terminalEmitted) {
                return this.#emit(active, control as unknown as Record<string, unknown>).then(
                  () => {
                    this.#notice({
                      profile,
                      sessionId,
                      kind: "question",
                      body: questionBody(clarifyPrompt.question),
                      project: workspace !== null,
                    })
                  },
                )
              }
              return undefined
            })
            .catch((err) => {
              console.error("[gots] prompt persistence failed:", err)
            })
        }),
    }

    const attach = (handle: AgentTurnHandle) => {
      active.handle = handle
      void handle.done
        .catch(async (err) => {
          await finishTerminal(
            active.stopping ? "cancelled" : "failed",
            active.stopping ? "run.cancelled" : "run.failed",
            {
              error: err instanceof Error ? err.message : String(err),
            },
          )
        })
        .finally(async () => {
          if (!active.terminalEmitted) {
            await finishTerminal(
              active.stopping ? "cancelled" : "completed",
              active.stopping ? "run.cancelled" : "run.completed",
              {},
            )
          }
        })
        .catch((err) => {
          console.error("[gots] run completion handler failed:", err)
        })
    }
    const fail = (err: unknown) =>
      finishTerminal("failed", "run.failed", {
        error: err instanceof Error ? err.message : String(err),
      })
    return { callbacks, attach, fail }
  }

  /**
   * Writes a routine's answer into a chat as the bot's own message (`display_kind:
   * routine_message`), once per run, and keeps it for the chat's next turn. `busy` means a turn is
   * running in that chat, so nothing was written and the caller holds the answer for a later tick.
   */
  async appendRoutineRow(
    profile: string,
    sessionId: string,
    answer: { key: string; jobId: string; run: string; name: string; text: string },
  ): Promise<"written" | "exists" | "busy"> {
    const rows = await this.#runStore.readRows(profile, sessionId)
    if (rows.some((row) => row.display_metadata?.routine === answer.key)) return "exists"
    // Checked after the read and right before the write: a turn starting in between is the narrow
    // race the plugin accepts too, and its row then reads as ordered just before the user's message.
    if (this.isSessionActive(profile, sessionId)) return "busy"
    await this.#runStore.ensureSessionMeta(profile, sessionId)
    await this.#runStore.appendRow(profile, sessionId, {
      role: "assistant",
      content: answer.text,
      display_kind: ROUTINE_KIND,
      display_metadata: { job_id: answer.jobId, run: answer.run, routine: answer.key },
    })
    await this.#runStore.addRoutineNote(profile, sessionId, {
      name: answer.name,
      text: answer.text.slice(0, MAX_NOTE_CHARS),
    })
    return "written"
  }

  async getRunState(profile: string, runId: string): Promise<RunSnapshotResponse> {
    const active = this.#activeByRun.get(runKey(profile, runId))
    if (active) {
      const pending = this.#pendingControlsOf(active)
      const approval = [...active.pendingApprovals.values()].find((w) => !w.settled)?.control as
        PendingApproval | undefined
      const clarify = [...active.pendingClarifies.values()].find((w) => !w.settled)?.control as
        PendingClarify | undefined
      // A run's end is told only once its last row is in the transcript, which a reader fetches next.
      const ending = active.terminalEmitted && !active.terminalEventEmitted
      return {
        run_id: active.meta.runId,
        session_id: active.meta.sessionId,
        status: ending ? "running" : active.meta.status,
        output: active.meta.output,
        usage: active.meta.usage ?? { input_tokens: 0, output_tokens: 0 },
        pending_controls: pending,
        ...(approval ? { approval } : {}),
        ...(clarify ? { clarify } : {}),
        ...(active.meta.error && !ending ? { error: active.meta.error } : {}),
      }
    }

    const stored = await this.#runStore.readRunMeta(profile, runId)
    if (!stored) {
      throw new RunError("Run not found.", 404, "run_not_found")
    }
    return {
      run_id: stored.runId,
      session_id: stored.sessionId,
      status: stored.status,
      output: stored.output,
      usage: stored.usage ?? { input_tokens: 0, output_tokens: 0 },
      pending_controls: [],
      ...(stored.error ? { error: stored.error } : {}),
    }
  }

  async openEventStream(
    profile: string,
    runId: string,
    lastSeq: number,
  ): Promise<{
    replay: GotsRunEvent[]
    alreadyDone: boolean
    next: () => Promise<GotsRunEvent | null>
    close: () => void
  }> {
    if (this.#openStreams >= this.#maxOpenStreams) {
      throw new RunError("Too many open event streams.", 503, "too_many_streams")
    }
    const active = this.#activeByRun.get(runKey(profile, runId))
    if (active) {
      const sub: StreamSubscriber = { queue: [], closed: false }
      const replay = active.events.filter((ev) => ev.seq > lastSeq)
      const alreadyDone =
        active.terminalEventEmitted || replay.some((ev) => isTerminalEventName(ev.event))
      if (alreadyDone) {
        return {
          replay,
          alreadyDone: true,
          next: async () => null,
          close: () => {},
        }
      }
      this.#openStreams += 1
      active.subscribers.add(sub)
      let released = false
      const close = () => {
        if (released) return
        released = true
        sub.closed = true
        active.subscribers.delete(sub)
        this.#openStreams = Math.max(0, this.#openStreams - 1)
        sub.wake?.()
      }
      return {
        replay,
        alreadyDone: false,
        next: async () => {
          while (!sub.closed) {
            if (sub.queue.length > 0) {
              const ev = sub.queue.shift()!
              if (isTerminalEventName(ev.event)) close()
              return ev
            }
            if (active.terminalEventEmitted) {
              close()
              return null
            }
            await new Promise<void>((resolve) => {
              sub.wake = resolve
            })
            sub.wake = undefined
          }
          return null
        },
        close,
      }
    }

    const stored = await this.#runStore.readRunMeta(profile, runId)
    if (!stored || stored.eventsPruned) {
      throw new RunError("Run not found.", 404, "run_not_found")
    }
    const events = await this.#runStore.readEvents(profile, runId)
    return {
      replay: events.filter((ev) => ev.seq > lastSeq),
      alreadyDone: true,
      next: async () => null,
      close: () => {},
    }
  }

  async stopRun(profile: string, runId: string): Promise<{ status: RunStatus }> {
    const active = this.#activeByRun.get(runKey(profile, runId))
    if (!active) {
      const stored = await this.#runStore.readRunMeta(profile, runId)
      if (!stored) throw new RunError("Run not found.", 404, "run_not_found")
      return { status: stored.status }
    }
    active.stopping = true
    await this.#settleWaitersOnStop(active)
    await active.handle?.stop()
    await Promise.race([
      active.handle?.done ?? Promise.resolve(),
      new Promise((r) => setTimeout(r, 3000)),
    ])
    return { status: active.meta.status }
  }

  async answerApproval(
    profile: string,
    runId: string,
    body: { request_id?: unknown; execution_generation?: unknown; choice?: unknown },
  ): Promise<void> {
    const active = this.#activeByRun.get(runKey(profile, runId))
    if (!active) {
      const stored = await this.#runStore.readRunMeta(profile, runId)
      if (!stored) throw new RunError("Run not found.", 404, "run_not_found")
      throw new RunError("No approval is pending.", 409, "approval_not_pending")
    }
    if (active.pendingApprovals.size === 0) {
      throw new RunError("No approval is pending.", 409, "approval_not_pending")
    }
    const waiter =
      typeof body.request_id === "string" ? active.pendingApprovals.get(body.request_id) : undefined
    if (!waiter || waiter.settled || body.execution_generation !== waiter.generation) {
      throw new RunError("Approval prompt is no longer active.", 409, "approval_not_active")
    }
    const offered = (waiter.control as PendingApproval).choices
    if (typeof body.choice !== "string" || !offered.includes(body.choice as ApprovalChoice)) {
      throw new RunError(`Choice must be one of: ${offered.join(", ")}`, 400, "invalid_choice")
    }

    waiter.settled = true
    clearPromptTimer(waiter)
    active.pendingApprovals.delete(waiter.promptId)
    if (active.pendingApprovals.size === 0 && active.pendingClarifies.size === 0) {
      active.meta.status = "running"
      await this.#runStore.writeRunMeta(profile, active.meta)
    }
    await this.#emit(active, {
      event: "approval.settled",
      prompt_id: waiter.promptId,
      execution_generation: waiter.generation,
      choice: body.choice,
    })
    waiter.resolve(body.choice as ApprovalChoice)
  }

  async answerClarify(
    profile: string,
    runId: string,
    body: { request_id?: unknown; execution_generation?: unknown; answer?: unknown },
  ): Promise<void> {
    const active = this.#activeByRun.get(runKey(profile, runId))
    if (!active) {
      const stored = await this.#runStore.readRunMeta(profile, runId)
      if (!stored) throw new RunError("Run not found.", 404, "run_not_found")
      throw new RunError("No clarifying question is pending.", 409, "clarify_not_pending")
    }
    if (active.pendingClarifies.size === 0) {
      throw new RunError("No clarifying question is pending.", 409, "clarify_not_pending")
    }
    const waiter =
      typeof body.request_id === "string" ? active.pendingClarifies.get(body.request_id) : undefined
    if (!waiter || waiter.settled || body.execution_generation !== waiter.generation) {
      throw new RunError("Clarifying question is no longer active.", 409, "clarify_not_active")
    }
    if (typeof body.answer !== "string") {
      throw new RunError("answer must be a string", 400, "invalid_answer")
    }

    waiter.settled = true
    clearPromptTimer(waiter)
    active.pendingClarifies.delete(waiter.promptId)
    if (active.pendingApprovals.size === 0 && active.pendingClarifies.size === 0) {
      active.meta.status = "running"
      await this.#runStore.writeRunMeta(profile, active.meta)
    }
    await this.#emit(active, {
      event: "clarify.settled",
      prompt_id: waiter.promptId,
      execution_generation: waiter.generation,
      answer: body.answer,
    })
    waiter.resolve(body.answer)
  }

  async getSession(profile: string, sessionId: string): Promise<SessionMeta> {
    const meta = await this.#runStore.readSessionMeta(profile, sessionId)
    if (!meta) {
      throw new RunError(`Session not found: ${sessionId}`, 404, "session_not_found")
    }
    return meta
  }

  async getSessionMessages(
    profile: string,
    sessionId: string,
    order: string | undefined,
    limit: number,
    offset: number,
  ): Promise<TranscriptRow[]> {
    const meta = await this.#runStore.readSessionMeta(profile, sessionId)
    if (!meta) {
      throw new RunError(`Session not found: ${sessionId}`, 404, "session_not_found")
    }
    const rows = await this.#runStore.readRows(profile, sessionId)
    return pageTranscriptRows(rows, order, limit, offset)
  }

  getLiveRuns(profile: string): LiveRunsPayload {
    const sessions: LiveRunsPayload["sessions"] = {}
    const runIds: LiveRunsPayload["run_ids"] = {}
    const waiting: LiveRunsPayload["waiting"] = {}
    const ended: LiveRunsPayload["ended"] = {}

    for (const active of this.#activeByRun.values()) {
      if (active.meta.profile !== profile || active.terminalEmitted) continue
      const sid = active.meta.sessionId
      sessions[sid] =
        active.meta.status === "waiting_for_approval" ? "waiting_for_approval" : "running"
      runIds[sid] = active.meta.runId
      const clarify = [...active.pendingClarifies.values()].find((w) => !w.settled)
      const approval = [...active.pendingApprovals.values()].find((w) => !w.settled)
      if (clarify) {
        waiting[sid] = {
          kind: "question",
          count: clarify.questionCount ?? 1,
        }
      } else if (approval) {
        waiting[sid] = {
          kind: "approval",
          command: (approval.control as PendingApproval).command,
        }
      }
    }

    const endedMap = this.#endedByProfile.get(profile)
    if (endedMap) {
      for (const [sid, at] of endedMap.entries()) {
        if (!sessions[sid]) ended[sid] = at
      }
    }

    return {
      sessions,
      run_ids: runIds,
      waiting,
      ended,
      now: this.#clock.now(),
      subagents: this.#helpers.runningBySession(profile),
      jobs: this.#jobs.running(profile),
      waking: {},
      ran_out: {},
    }
  }

  async #sweepWaitingQueues(): Promise<void> {
    for (const profile of await this.#profiles()) {
      if (this.#activeByRun.size + this.#reservedSlots >= this.#maxRunningAgents) break
      const sessions = await this.#queueStore.listWaitingSessions(profile)
      for (const sessionId of sessions) {
        if (this.#activeByRun.size + this.#reservedSlots >= this.#maxRunningAgents) return
        const sKey = sessionKey(profile, sessionId)
        if (this.#activeBySession.has(sKey) || this.#reservedSessions.has(sKey)) continue
        await this.#dispatchNext(profile, sessionId)
      }
    }
  }

  async #dispatchNext(profile: string, sessionId: string): Promise<void> {
    const sKey = sessionKey(profile, sessionId)
    if (this.#dispatching.has(sKey) || this.#activeBySession.has(sKey)) return
    this.#dispatching.add(sKey)
    try {
      const { head, paused } = await this.#queueStore.peekHead(profile, sessionId)
      if (!head || paused || this.#activeBySession.has(sKey)) return
      let prompt: string
      try {
        prompt = parseRunInput(head.body)
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Invalid queued message."
        await this.#queueStore.markError(profile, sessionId, head.id, msg, true)
        return
      }
      const model =
        typeof head.body.model === "string" && head.body.model.trim()
          ? head.body.model.trim()
          : undefined
      try {
        const { run_id } = await this.startRun({
          profile,
          sessionId,
          prompt,
          idempotencyKey: head.id,
          model,
        })
        await this.#queueStore.markSent(profile, sessionId, head.id, run_id)
      } catch (err) {
        if (err instanceof RunError && (err.code === "session_busy" || err.status === 429)) {
          return
        }
        const msg = err instanceof Error ? err.message : "Could not start queued message."
        await this.#queueStore.markError(profile, sessionId, head.id, msg, true)
      }
    } finally {
      this.#dispatching.delete(sKey)
    }
  }

  async #statusOfRun(profile: string, runId: string): Promise<RunStatus | undefined> {
    const active = this.#activeByRun.get(runKey(profile, runId))
    if (active) return active.meta.status
    const stored = await this.#runStore.readRunMeta(profile, runId)
    return stored?.status
  }

  async getQueue(profile: string, sessionId: string) {
    const found = await this.#queueStore.readQueue(profile, sessionId)
    const sent = await Promise.all(
      found.sent.map(async (item) => ({
        ...item,
        run_status: item.run_id ? ((await this.#statusOfRun(profile, item.run_id)) ?? null) : null,
      })),
    )
    return {
      object: "gots.queue",
      items: found.items,
      sent,
      paused: found.paused,
    }
  }

  async enqueueMessage(
    profile: string,
    sessionId: string,
    text: string,
    attachments: QueuedAttachment[],
    body: Record<string, unknown>,
  ): Promise<QueuedItem> {
    const item = await this.#queueStore.enqueue(profile, sessionId, text, attachments, body)
    if (!this.#activeBySession.has(sessionKey(profile, sessionId))) {
      void this.#dispatchNext(profile, sessionId)
    }
    return item
  }

  async removeQueued(profile: string, sessionId: string, itemId: string): Promise<boolean> {
    return this.#queueStore.remove(profile, sessionId, itemId)
  }

  async promoteQueued(profile: string, sessionId: string, itemId: string): Promise<boolean> {
    const ok = await this.#queueStore.promote(profile, sessionId, itemId)
    if (ok && !this.#activeBySession.has(sessionKey(profile, sessionId))) {
      void this.#dispatchNext(profile, sessionId)
    }
    return ok
  }

  async steerRun(
    profile: string,
    runId: string,
    text: string,
  ): Promise<{ steered: boolean; requeued?: boolean }> {
    const trimmed = text.trim()
    if (!trimmed) {
      throw new RunError("Steer text cannot be empty.", 400, "invalid_request")
    }
    const active = this.#activeByRun.get(runKey(profile, runId))
    if (!active || active.terminalEmitted || active.meta.status !== "running") {
      throw new RunError("The reply isn't running, so it can't be steered.", 409, "not_running")
    }
    const accepted = active.handle?.steer ? await active.handle.steer(trimmed) : false
    if (!accepted) {
      await this.#queueStore.requeueUnreadSteer(profile, active.meta.sessionId, runId, trimmed)
      return { steered: false, requeued: true }
    }
    await this.#runStore.appendRow(profile, active.meta.sessionId, {
      role: "user",
      content: trimmed,
    })
    return { steered: true }
  }

  async steerQueued(profile: string, sessionId: string, itemId: string) {
    const active = this.#activeBySession.get(sessionKey(profile, sessionId))
    if (!active || active.terminalEmitted || active.meta.status !== "running") {
      throw new RunError("The reply isn't running, so it can't be steered.", 409, "not_running")
    }
    const item = await this.#queueStore.take(profile, sessionId, itemId)
    if (!item) {
      throw new RunError("That message isn't waiting any more.", 404, "not_found")
    }
    let said: string
    try {
      // A message with files steers with its `<attachment>` lines, which only the body holds.
      said = (item.attachments.length ? "" : item.text.trim()) || parseRunInput(item.body).trim()
    } catch (err) {
      await this.#queueStore.putBack(profile, sessionId, item)
      if (err instanceof UnsupportedAttachmentError || err instanceof InvalidRunInputError) {
        throw new RunError("Only text can steer a reply.", 409, "invalid_steer")
      }
      throw err
    }
    try {
      const outcome = await this.steerRun(profile, active.meta.runId, said)
      return {
        object: "gots.queue.steered",
        id: item.id,
        run_id: active.meta.runId,
        text: said,
        ...(outcome.requeued ? { requeued: true } : {}),
      }
    } catch (err) {
      await this.#queueStore.putBack(profile, sessionId, item)
      throw err
    }
  }

  async listModels(profile: string) {
    const profileCfg = await this.#hostStore.getProfile(profile)
    if (!profileCfg) {
      throw new RunError("Profile not found.", 404, "not_found")
    }
    const agent = this.#agents[profileCfg.agent]
    const listed = agent?.listModels ? await agent.listModels() : []
    const models = listed.map((m) => m.id)
    const defaultModel = listed.find((m) => m.isDefault)?.id ?? models[0]
    const name = profileCfg.agent === "claude" ? "Claude" : "Codex"
    return {
      model: defaultModel,
      provider: profileCfg.agent,
      providers: models.length > 0 ? [{ slug: profileCfg.agent, name, models }] : [],
    }
  }

  async getSessionTodos(profile: string, sessionId: string) {
    const rows = await this.#runStore.readRows(profile, sessionId)
    let calls = new Map<string, boolean>()
    let found: {
      revision: number
      todos: Array<{ id: string; content: string; status: string; parent?: string; depth: number }>
      progress: { done: number; total: number }
    } | null = null
    for (const row of rows) {
      if (row.role === "user") {
        calls = new Map()
        continue
      }
      if (row.role === "assistant") {
        calls = new Map()
        for (const call of row.tool_calls ?? []) {
          if (call.id && TODO_TOOLS.has(call.function.name)) {
            calls.set(call.id, true)
          }
        }
        continue
      }
      if (row.role !== "tool" || !row.tool_call_id || !calls.get(row.tool_call_id)) continue
      try {
        const parsed = JSON.parse(row.content) as {
          todos?: unknown
          revision?: unknown
        }
        if (!Array.isArray(parsed.todos)) continue
        const todos = parsed.todos.flatMap((raw) => {
          if (!raw || typeof raw !== "object") return []
          const rec = raw as Record<string, unknown>
          const id = rec.id
          const content = rec.content
          const status = rec.status
          if (
            (typeof id !== "string" && typeof id !== "number") ||
            typeof content !== "string" ||
            typeof status !== "string" ||
            !TODO_STATUSES.has(status)
          ) {
            return []
          }
          return [
            {
              id: String(id),
              content,
              status,
              ...(typeof rec.parent === "string" || typeof rec.parent === "number"
                ? { parent: String(rec.parent) }
                : {}),
              depth: 0,
            },
          ]
        })
        const counted = todos.filter((t) => t.status !== "cancelled")
        const done = counted.filter((t) => t.status === "completed").length
        const revision =
          typeof parsed.revision === "number" && parsed.revision >= 0 ? parsed.revision : 0
        found = { revision, todos, progress: { done, total: counted.length } }
      } catch {
        // Ignore unparseable tool results.
      }
    }
    return found ?? { revision: null, todos: null, progress: null }
  }

  /** Every run this profile holds, repaired and newest first: what an A2A `tasks/list` reads. */
  async listRuns(profile: string): Promise<RunMeta[]> {
    return this.#runStore.repairAndListRuns(profile)
  }

  async waitForRun(profile: string, runId: string): Promise<RunOutcome> {
    const key = runKey(profile, runId)
    const active = this.#activeByRun.get(key)
    if (active) {
      return active.outcome
    }
    const cached = this.#recentOutcomes.get(key)
    if (cached) return cached
    const stored = await this.#runStore.readRunMeta(profile, runId)
    if (!stored) {
      throw new RunError("Run not found.", 404, "run_not_found")
    }
    return {
      status: stored.status,
      output: stored.output,
      ...(stored.error ? { error: stored.error } : {}),
      approvalTimedOut: false,
    }
  }

  async shutdown(): Promise<void> {
    const actives = [...this.#activeByRun.values()]
    for (const active of actives) {
      active.stopping = true
      await this.#settleWaitersOnStop(active)
    }
    await Promise.allSettled(actives.map((a) => a.handle?.stop()))
    await Promise.allSettled(Object.values(this.#agents).map((a) => a?.shutdown()))
    await Promise.race([
      Promise.allSettled(actives.map((a) => a.handle?.done)),
      new Promise((r) => setTimeout(r, 2000)),
    ])
  }
}
