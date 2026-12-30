import { profileBaseUrl } from "../link/link.ts"
import { ProjectError, type ProjectStore } from "../projects/store.ts"
import type { RunOutcome, RunSupervisor } from "../runs/supervisor.ts"
import { RunError } from "../runs/supervisor.ts"
import type { HostStore } from "../store/host-store.ts"
import { notifyTaskEnd } from "./push.ts"
import { a2aProfile, readA2a, type A2aFile } from "./store.ts"
import {
  ERR,
  TASK_STATE,
  type TaskState,
  type WireMessage,
  type WireTask,
  promptOf,
  taskOf,
} from "./wire.ts"

/** A peer's conversation is one run store session, and its id is the caller's, unchanged. */
export const SESSION_PREFIX = "a2a-"
/** `validateSessionId` allows 128 characters and the prefix takes four. */
export const MAX_CONTEXT_CHARS = 120
const CONTEXT_RE = /^[A-Za-z0-9_-]+$/

export interface DoorDeps {
  home: string
  /** The address the app links to, which is how a chat row names its bot. */
  hostUrl: string
  supervisor: RunSupervisor
  projects: ProjectStore
  hostStore: HostStore
}

/** A refusal this door answers itself, before or instead of a run. */
export class Refusal extends Error {
  /** A JSON-RPC code when the refusal is about the request, absent when it is about the task. */
  readonly rpcCode: number | undefined

  constructor(message: string, rpcCode?: number) {
    super(message)
    this.name = "Refusal"
    this.rpcCode = rpcCode
  }
}

export function sessionFor(contextId: string): string {
  return `${SESSION_PREFIX}${contextId}`
}

export function contextOfSession(sessionId: string): string {
  return sessionId.startsWith(SESSION_PREFIX) ? sessionId.slice(SESSION_PREFIX.length) : ""
}

/** The bot id the app draws a host profile's threads under (`hostBotId(profileBaseUrl(...))`). */
export function botIdFor(hostUrl: string, profile: string): string {
  return `host:${profileBaseUrl(hostUrl, profile).replace(/\/v1$/, "")}`
}

function contextFrom(message: WireMessage): string {
  const raw = typeof message.contextId === "string" ? message.contextId.trim() : ""
  if (raw === "") {
    // A caller with no context of its own gets one per message, so the retry still lands once.
    const seed =
      typeof message.messageId === "string" && message.messageId.trim() ? message.messageId : "task"
    return `m${seed.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "1"}`
  }
  if (raw.length > MAX_CONTEXT_CHARS || !CONTEXT_RE.test(raw)) {
    throw new Refusal(
      `A contextId is at most ${MAX_CONTEXT_CHARS} characters of letters, digits, underscore or hyphen.`,
    )
  }
  return raw
}

function titleOf(prompt: string): string {
  const line = prompt.replace(/\s+/g, " ").trim()
  if (line === "") return "A2A task"
  return line.length > 60 ? `${line.slice(0, 57)}…` : line
}

/** Writes the chat row the app's Code list draws, through the store that owns `chats.json`. */
async function noteChat(
  deps: DoorDeps,
  profile: string,
  contextId: string,
  projectId: string,
  title: string,
  at: number,
): Promise<void> {
  const chatId = sessionFor(contextId)
  await deps.hostStore.mergeProfileChats(profile, {
    [chatId]: {
      at,
      value: {
        title,
        hermesSessionId: chatId,
        projectId,
        profileId: botIdFor(deps.hostUrl, profile),
        createdAt: at,
        updatedAt: at,
      },
    },
  })
}

export interface SendOutcome {
  task: WireTask
  runId: string
}

/**
 * One send: the context names a session, the session gets the named project as its workspace, the
 * run starts under the caller's `messageId`, and the task carries the answer when it arrives in time.
 * A task that outlives the reply window answers `WORKING`, because the run goes on and `GetTask`
 * follows.
 */
export async function openSend(
  deps: DoorDeps,
  profile: string,
  message: WireMessage,
): Promise<{ runId: string; contextId: string }> {
  const prompt = promptOf(message)
  if (prompt.trim() === "") {
    throw new Refusal("The message carries no text.", -32602)
  }
  const contextId = contextFrom(message)
  const sessionId = sessionFor(contextId)
  const a2a: A2aFile = await readA2a(deps.home)
  const held = a2aProfile(a2a, profile)
  if (!held.projectId) {
    throw new Refusal(
      `This host has no project for ${profile}'s tasks yet. Run \`gots a2a use <project>\` on the machine.`,
    )
  }
  const title = titleOf(prompt)

  try {
    await deps.projects.ensureWorkspace(profile, sessionId, {
      projectId: held.projectId,
      mode: "auto",
    })
    const { run_id: runId } = await deps.supervisor.startRun({
      profile,
      sessionId,
      prompt,
      ...(typeof message.messageId === "string" && message.messageId !== ""
        ? { idempotencyKey: message.messageId }
        : {}),
      promptTimeoutMs: a2a.replySeconds * 1000,
    })
    // The run exists, so the chat row describes a task rather than a request that was refused.
    await noteChat(deps, profile, contextId, held.projectId, title, Date.now())
    return { runId, contextId }
  } catch (err) {
    if (err instanceof Refusal) throw err
    if (err instanceof RunError) {
      throw new Refusal(err.message)
    }
    if (err instanceof ProjectError) {
      throw new Refusal(err.message)
    }
    throw err
  }
}

/** One send that answers when the run ends, or `WORKING` when the reply window closes first. */
export async function sendTask(
  deps: DoorDeps,
  profile: string,
  message: WireMessage,
): Promise<SendOutcome> {
  const { runId, contextId } = await openSend(deps, profile, message)
  const a2a = await readA2a(deps.home)
  const outcome = await settleWithin(deps.supervisor, profile, runId, a2a.replySeconds * 1000)
  if (!outcome) {
    const token = a2aProfile(a2a, profile).token
    if (token) {
      // A peer that asked to be told is told when the run ends, even though its reply window closed.
      void settleLater(deps, profile, runId, contextId, token)
    }
    return {
      runId,
      task: taskOf({
        id: runId,
        contextId,
        state: TASK_STATE.working,
        text: `The task is running. Ask ${runId} for it.`,
        at: Date.now(),
        artifact: false,
      }),
    }
  }
  const task = taskFromOutcome(runId, contextId, outcome)
  const token = a2aProfile(a2a, profile).token
  if (token) {
    // A peer that asked to be told gets one signed callback; a peer that did not, nothing.
    await notifyTaskEnd(deps.home, profile, runId, task, token)
  }
  return { runId, task }
}

/** The task the run's own state gives, which is what `GetTask` answers too. */
export function taskFromOutcome(runId: string, contextId: string, outcome: RunOutcome): WireTask {
  const text = (outcome.reply ?? outcome.output ?? "").trim()
  const state: TaskState =
    outcome.status === "completed"
      ? TASK_STATE.completed
      : outcome.status === "cancelled"
        ? TASK_STATE.canceled
        : TASK_STATE.failed
  const reason =
    state === TASK_STATE.completed
      ? text || "(the agent answered nothing)"
      : (outcome.error ?? text) || "The run ended without an answer."
  return taskOf({
    id: runId,
    contextId,
    state,
    text: reason,
    at: Date.now(),
    artifact: state === TASK_STATE.completed,
  })
}

/** Waits for the run, or answers null when the reply window closes first. */
export async function settleWithin(
  supervisor: RunSupervisor,
  profile: string,
  runId: string,
  ms: number,
): Promise<RunOutcome | null> {
  let timer: NodeJS.Timeout | undefined
  const window = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
    timer.unref?.()
  })
  try {
    return await Promise.race([supervisor.waitForRun(profile, runId), window])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** A task this host holds, read from the run the peer may ask about again. */
export async function getTask(deps: DoorDeps, profile: string, taskId: string): Promise<WireTask> {
  const state = await deps.supervisor.getRunState(profile, taskId)
  if (!state.session_id.startsWith(SESSION_PREFIX)) {
    throw new Refusal("No task of that id.", ERR.taskNotFound)
  }
  const words = (state.output ?? "").trim()
  return taskOf({
    id: state.run_id,
    contextId: contextOfSession(state.session_id),
    state: stateOfRun(state.status),
    text: words || "The agent answered nothing.",
    at: Date.now(),
    artifact: state.status === "completed" && words !== "",
  })
}

/** Every task this host holds for one context, or for all of them. */
export async function listTasks(
  deps: DoorDeps,
  profile: string,
  contextId: string | undefined,
): Promise<WireTask[]> {
  const metas = await deps.supervisor.listRuns(profile)
  const wanted = contextId ? sessionFor(contextId) : null
  return metas
    .filter((meta) => meta.sessionId.startsWith(SESSION_PREFIX))
    .filter((meta) => wanted === null || meta.sessionId === wanted)
    .map((meta) => {
      const text = (meta.output ?? "").trim()
      return taskOf({
        id: meta.runId,
        contextId: contextOfSession(meta.sessionId),
        state: stateOfRun(meta.status),
        text: text || (meta.error ?? "The task has not answered yet."),
        at: meta.endedAt ?? meta.startedAt,
        artifact: meta.status === "completed",
      })
    })
}

/** Stops a task, and answers the task as it now stands. */
export async function cancelTask(
  deps: DoorDeps,
  profile: string,
  taskId: string,
): Promise<WireTask> {
  const state = await deps.supervisor.getRunState(profile, taskId)
  if (!state.session_id.startsWith(SESSION_PREFIX)) {
    throw new Refusal("No task of that id.", ERR.taskNotFound)
  }
  if (state.status !== "running" && state.status !== "waiting_for_approval") {
    throw new Refusal("This task already ended.", ERR.taskNotCancelable)
  }
  const stopped = await deps.supervisor.stopRun(profile, taskId)
  const text = (state.output ?? "").trim()
  // A run that would not stop is not cancelled, and the task says what it did.
  const after = stateOfRun(stopped.status)
  return taskOf({
    id: state.run_id,
    contextId: contextOfSession(state.session_id),
    state: after === TASK_STATE.canceled ? TASK_STATE.canceled : after,
    text:
      text ||
      (after === TASK_STATE.canceled ? "The task was stopped." : "The task is still running."),
    at: Date.now(),
    artifact: false,
  })
}

function stateOfRun(status: string): TaskState {
  if (status === "completed") return TASK_STATE.completed
  if (status === "cancelled") return TASK_STATE.canceled
  if (status === "failed") return TASK_STATE.failed
  if (status === "interrupted") return TASK_STATE.failed
  if (status === "waiting_for_approval") return TASK_STATE.inputRequired
  return TASK_STATE.working
}

/** Waits out a run the reply window left behind, so its callback still goes once. */
export async function settleLater(
  deps: DoorDeps,
  profile: string,
  runId: string,
  contextId: string,
  token: string,
): Promise<void> {
  try {
    const outcome = await deps.supervisor.waitForRun(profile, runId)
    await notifyTaskEnd(
      deps.home,
      profile,
      runId,
      taskFromOutcome(runId, contextId, outcome),
      token,
    )
  } catch {
    // Nobody waits on this thread of work: the task keeps its answer for GetTask either way.
  }
}
