import type { Context } from "hono"
import { AttachmentError, readBoundedBody } from "../media/attachments.ts"
import { bearerTokenOf, constantTimeEqual } from "../api/security.ts"
import { sseResponse } from "../api/sse.ts"
import { DEFAULT_KEEPALIVE_MS, isTerminalEventName } from "../model/runs.ts"
import { a2aProfile, readA2a } from "./store.ts"
import { callbackAllowed, deletePush, getPush, listPushes, setPush } from "./push.ts"
import {
  Refusal,
  SESSION_PREFIX,
  cancelTask,
  getTask,
  listTasks,
  openSend,
  sendTask,
  settleLater,
  type DoorDeps,
} from "./tasks.ts"
import {
  ERR,
  METHOD_TABLE,
  TASK_STATE,
  envelope,
  refusal,
  taskOf,
  versionAccepted,
  type WireMessage,
} from "./wire.ts"

/** A peer's message is text and a little structure, never a file: 1 MiB is far past any real one. */
export const MAX_A2A_BODY_BYTES = 1024 * 1024

/**
 * One request at the door: the token, then the body, then the method. The token is compared before
 * the body is read, so a wrong credential costs a peer nothing. Every answer is a JSON-RPC envelope.
 */
export async function handleA2a(c: Context, profile: string, deps: DoorDeps): Promise<Response> {
  const a2a = await readA2a(deps.home)
  const expected = a2aProfile(a2a, profile).token
  const token = bearerTokenOf(c.req.header("authorization"))
  if (!expected || !token || !constantTimeEqual(token, expected)) {
    return c.json(
      refusal(null, ERR.unauthorized, "A peer token is required and did not match."),
      200,
    )
  }

  let raw: string
  try {
    const bytes = await readBoundedBody(c.req.raw, MAX_A2A_BODY_BYTES)
    raw = new TextDecoder().decode(bytes)
  } catch (err) {
    if (err instanceof AttachmentError) {
      return c.json(
        refusal(null, ERR.invalidRequest, `A message is at most ${MAX_A2A_BODY_BYTES} bytes.`),
        413,
      )
    }
    throw err
  }

  let body: { id?: unknown; method?: unknown; params?: unknown }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object")
    }
    body = parsed as { id?: unknown; method?: unknown; params?: unknown }
  } catch {
    return c.json(refusal(null, ERR.parse, "The body is not a JSON-RPC request."), 200)
  }

  const id = body.id ?? null
  if (!versionAccepted(c.req.header("a2a-version"))) {
    return c.json(refusal(id, ERR.invalidParams, "This host answers A2A version 1.0."), 200)
  }
  const method = typeof body.method === "string" ? body.method : ""
  const action = METHOD_TABLE[method]
  if (!action) {
    return c.json(
      refusal(id, ERR.methodNotFound, `This host does not answer ${method || "that method"}.`),
      200,
    )
  }

  const params = (body.params ?? {}) as {
    message?: WireMessage
    taskId?: unknown
    contextId?: unknown
    pushNotificationConfig?: unknown
  }
  const message = params.message
  // A send and a stream carry a message; the task methods name a task instead.
  const carriesMessage = action === "send" || action === "stream"
  if (carriesMessage && (!message || typeof message !== "object")) {
    return c.json(refusal(id, ERR.invalidParams, "A message is required."), 200)
  }
  const wire = message as WireMessage

  if (action.startsWith("push_")) {
    const taskId = typeof params.taskId === "string" ? params.taskId : ""
    if (taskId === "") {
      return c.json(refusal(id, ERR.invalidParams, "A taskId is required."), 200)
    }
    const owned = await holdsTask(deps, profile, taskId)
    if (!owned) {
      return c.json(refusal(id, ERR.taskNotFound, "No task of that id."), 200)
    }
    if (action === "push_create") {
      const config = (params.pushNotificationConfig ?? {}) as { url?: unknown }
      if (!callbackAllowed(config.url)) {
        return c.json(
          refusal(id, ERR.invalidParams, "A callback url is http or https, with no credentials."),
          200,
        )
      }
      const record = await setPush(deps.home, profile, taskId, config.url as string)
      return c.json(
        envelope(id, {
          pushNotificationConfig: { taskId, url: record.url, createdAt: record.createdAt },
        }),
        200,
      )
    }
    if (action === "push_get") {
      const record = await getPush(deps.home, profile, taskId)
      if (!record) return c.json(refusal(id, ERR.taskNotFound, "No callback for that task."), 200)
      return c.json(
        envelope(id, {
          pushNotificationConfig: { taskId, url: record.url, createdAt: record.createdAt },
        }),
        200,
      )
    }
    if (action === "push_list") {
      const all = await listPushes(deps.home, profile)
      return c.json(
        envelope(id, {
          pushNotificationConfigs: Object.entries(all).map(([taskId, record]) => ({
            taskId,
            url: record.url,
            createdAt: record.createdAt,
          })),
        }),
        200,
      )
    }
    const removed = await deletePush(deps.home, profile, taskId)
    if (!removed) return c.json(refusal(id, ERR.taskNotFound, "No callback for that task."), 200)
    return c.json(envelope(id, {}), 200)
  }

  if (action === "get" || action === "cancel" || action === "list") {
    try {
      if (action === "list") {
        const contextId = typeof params.contextId === "string" ? params.contextId : undefined
        const tasks = await listTasks(deps, profile, contextId)
        return c.json(envelope(id, { tasks }), 200)
      }
      const taskId = typeof params.taskId === "string" ? params.taskId : ""
      if (taskId === "") {
        return c.json(refusal(id, ERR.invalidParams, "A taskId is required."), 200)
      }
      const task =
        action === "get"
          ? await getTask(deps, profile, taskId)
          : await cancelTask(deps, profile, taskId)
      return c.json(envelope(id, { task }), 200)
    } catch (err) {
      if (err instanceof Refusal && err.rpcCode !== undefined) {
        return c.json(refusal(id, err.rpcCode, err.message), 200)
      }
      return c.json(refusal(id, ERR.taskNotFound, "No task of that id."), 200)
    }
  }

  if (action === "subscribe") {
    const taskId = typeof params.taskId === "string" ? params.taskId : ""
    try {
      const state = await deps.supervisor.getRunState(profile, taskId)
      if (!state.session_id.startsWith(SESSION_PREFIX)) {
        return c.json(refusal(id, ERR.taskNotFound, "No task of that id."), 200)
      }
      const opened = await deps.supervisor.openEventStream(profile, taskId, -1)
      return framesFor(c, id, taskId, contextOf(state.session_id), opened)
    } catch {
      return c.json(refusal(id, ERR.taskNotFound, "No task of that id."), 200)
    }
  }

  try {
    if (action === "stream") {
      const { runId, contextId } = await openSend(deps, profile, wire)
      const opened = await deps.supervisor.openEventStream(profile, runId, -1)
      const token = a2aProfile(await readA2a(deps.home), profile).token
      // A peer that filed a callback gets it whichever way it followed the task.
      if (token) void settleLater(deps, profile, runId, contextId, token)
      return framesFor(c, id, runId, contextId, opened)
    }
    const { task } = await sendTask(deps, profile, wire)
    return c.json(envelope(id, { task }), 200)
  } catch (err) {
    if (err instanceof Refusal) {
      if (err.rpcCode !== undefined) {
        return c.json(refusal(id, err.rpcCode, err.message), 200)
      }
      // A refusal about the task itself: the peer reads a state and a reason, not an error code.
      const task = taskOf({
        id: `task-${Date.now().toString(36)}`,
        contextId: typeof wire?.contextId === "string" ? wire.contextId : "",
        state: TASK_STATE.rejected,
        text: err.message,
        at: Date.now(),
        artifact: false,
      })
      return c.json(envelope(id, { task }), 200)
    }
    const reason = err instanceof Error ? err.message : String(err)
    return c.json(refusal(id, ERR.internal, reason.slice(0, 200)), 200)
  }
}

/** One stream of a task's life: a status frame per run event, an artifact when the answer lands. */
function framesFor(
  c: Context,
  id: unknown,
  runId: string,
  contextId: string,
  opened: Awaited<ReturnType<DoorDeps["supervisor"]["openEventStream"]>>,
): Response {
  return sseResponse(c.req.raw, opened, {
    keepaliveMs: DEFAULT_KEEPALIVE_MS,
    doneOn: (ev) => isTerminalEventName(ev.event),
    close: () => opened.close(),
    finalFrame: ": done\n\n",
    format: (ev) => {
      const record = ev as unknown as {
        delta?: unknown
        text?: unknown
        output?: unknown
        error?: unknown
      }
      const state =
        ev.event === "run.completed"
          ? TASK_STATE.completed
          : ev.event === "run.cancelled"
            ? TASK_STATE.canceled
            : ev.event === "run.failed" || ev.event === "run.interrupted"
              ? TASK_STATE.failed
              : TASK_STATE.working
      const terminal =
        state === TASK_STATE.completed ||
        state === TASK_STATE.failed ||
        state === TASK_STATE.canceled
      const words = terminal
        ? typeof record.error === "string" && record.error.trim() !== ""
          ? record.error
          : typeof record.output === "string"
            ? record.output
            : ""
        : typeof record.delta === "string"
          ? record.delta
          : typeof record.text === "string"
            ? record.text
            : ""
      const empty = words.trim() === ""
      const task = taskOf({
        id: runId,
        contextId,
        state,
        text: empty
          ? state === TASK_STATE.working
            ? "The task is running."
            : state === TASK_STATE.failed
              ? "The task failed without a reason."
              : "The task ended."
          : words,
        at: ev.timestamp,
        artifact: state === TASK_STATE.completed,
      })
      const frames = [`data: ${JSON.stringify(envelope(id, { statusUpdate: task }))}\n\n`]
      if (state === TASK_STATE.completed) {
        frames.push(
          `data: ${JSON.stringify(envelope(id, { artifactUpdate: { taskId: runId, artifact: task.artifacts[0] } }))}\n\n`,
        )
      }
      return frames.join("")
    },
  })
}

function contextOf(sessionId: string): string {
  return sessionId.startsWith(SESSION_PREFIX) ? sessionId.slice(SESSION_PREFIX.length) : ""
}

/** True when the id names a run this host answers for as a task. */
async function holdsTask(deps: DoorDeps, profile: string, taskId: string): Promise<boolean> {
  try {
    const state = await deps.supervisor.getRunState(profile, taskId)
    return state.session_id.startsWith(SESSION_PREFIX)
  } catch {
    return false
  }
}
