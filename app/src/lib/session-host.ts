/**
 * A coding session's routes on the bot's Gots plugin: its workspace, made before every turn and read
 * by the screen, its mode, the files it filed and its close. What the host answers is kept on the
 * chat's own row, in the fields earlier versions of Gots write too, so both read one session.
 */
import { readLiveRun, readRun, respond, type Connection } from "@/chat-next/api"
import { db, type Conversation } from "@/lib/db"
import { libraryIn } from "@/lib/project-board"
import { pluginCall, PluginRefused, type HostConnection } from "@/lib/plugin-info"
import {
  closeIn,
  modeOf,
  type SessionClose,
  workspaceIn,
  type SessionMode,
  type SessionWorkspace,
} from "@/lib/session-work"

const at = (session: string, route: string) => `/sessions/${encodeURIComponent(session)}${route}`

/**
 * Gives a project session its worktrees (made on the first call, named with a short random branch) and points its
 * tools into the primary one, which lives only in the gateway's memory, so it runs before every turn.
 * A 409 is the plugin refusing the turn, in its own words: a repository still being added, one the
 * session works in removed, or the project archived.
 */
export async function ensureWorkspace(
  host: HostConnection,
  session: string,
  ask: { projectId: string; mode?: SessionMode; repos?: string[] },
): Promise<SessionWorkspace> {
  const body = await pluginCall(host, at(session, "/workspace"), {
    body: {
      project_id: ask.projectId,
      mode: ask.mode,
      ...(ask.repos ? { repos: ask.repos } : {}),
    },
  })
  const workspace = workspaceIn(body, session)
  if (!workspace) throw new Error("The plugin didn't make the session's workspace.")
  return workspace
}

export async function readWorkspace(host: HostConnection, session: string, signal?: AbortSignal) {
  return workspaceIn(await pluginCall(host, at(session, "/workspace"), { signal }), session)
}

/** Changes the session's mode; the plugin also sets a waiting plan aside, and Auto answers a waiting command. */
export async function setWorkspaceMode(host: HostConnection, session: string, mode: SessionMode) {
  try {
    return workspaceIn(await pluginCall(host, at(session, "/mode"), { body: { mode } }), session)
  } catch (error) {
    // Before its first turn a session has no workspace: the mode waits on the row for it.
    if (error instanceof PluginRefused && error.status === 404) return null
    throw error
  }
}

/** The files the session filed in its own folder. */
export async function readSessionLibrary(
  host: HostConnection,
  session: string,
  signal?: AbortSignal,
) {
  return libraryIn(await pluginCall(host, at(session, "/library"), { signal }))
}

/**
 * Asks the host to close the session: its worktrees go, but for any with work not yet pushed, and
 * each open pull request is closed and its branch deleted on GitHub. The host answers at once and
 * finishes on its own; `readClose` tells how it went.
 */
export async function startClose(host: HostConnection, session: string) {
  return closeIn(await pluginCall(host, at(session, "/closes"), { body: {} }))
}

/** The session's close as the host recorded it. */
export async function readClose(host: HostConnection, session: string, signal?: AbortSignal) {
  return closeIn(await pluginCall(host, at(session, "/closes"), { signal }))
}

/** A plugin from before `closes`: the close runs in the request, which answers when it's done. */
export async function closeNow(host: HostConnection, session: string) {
  const body = (await pluginCall(host, at(session, "/close"), { body: {} })) as object
  return closeIn({ ...body, state: "done" })
}

/** How often, and for how long, a close is read until the host says it's done. */
const CLOSE_EVERY_MS = 2_000
const CLOSE_FOR_MS = 5 * 60_000

/**
 * Waits for the host to finish a close it took, and answers how it ended; `closing` if it hadn't
 * by the time the app stopped asking. A read that fails is asked again.
 */
export async function followClose(host: HostConnection, session: string): Promise<SessionClose> {
  const until = Date.now() + CLOSE_FOR_MS
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, CLOSE_EVERY_MS))
    try {
      const close = await readClose(host, session)
      if (close.state !== "closing") return close
    } catch {
      // The host away for a moment: ask again.
    }
  }
  return { state: "closing", kept: 0, error: null }
}

/** Keeps what the host answered on the chat's row, writing only what changed. */
export async function keepWorkspace(chatId: string, workspace: SessionWorkspace | null) {
  const row = await db.conversations.get(chatId)
  if (!row) return
  if (!workspace) {
    // No workspace of this session's own: a plan held from another session would be approved here.
    if (row.planPending || row.planFile)
      await db.conversations.update(chatId, { planPending: false, planFile: undefined })
    return
  }
  const next: Partial<Conversation> = {
    mode: workspace.mode,
    worktree: {
      branch: workspace.branch,
      repos: workspace.repos,
      instructions: workspace.instructions,
    },
    planPending: workspace.planPending,
    planFile: workspace.planFile ?? undefined,
    blocked: workspace.blocked ?? undefined,
  }
  const same = Object.entries(next).every(
    ([key, value]) => JSON.stringify(row[key]) === JSON.stringify(value),
  )
  if (!same) await db.conversations.update(chatId, next)
}

/** The session's branch, as the row keeps it. */
export function branchOf(chat: Conversation) {
  const worktree = chat.worktree as { branch?: unknown } | undefined
  return typeof worktree?.branch === "string" ? worktree.branch : undefined
}

/** The session's mode, as the row keeps it. */
export const modeOfChat = (chat: Conversation) => modeOf(chat.mode)

/**
 * Answers a session's waiting command from a list, the way its own page would: the run it waits in,
 * then the prompt that run holds. False where nothing waits any more, or the wait is not a command
 * the answer fits (the page asks again then).
 */
export async function answerWait(connection: Connection, session: string, choice: string) {
  const run = await readLiveRun(connection, session)
  if (!run) return false
  const waiting = await readRun(connection, run)
  if (waiting?.kind !== "approval") return false
  // A host that names no answers takes the two every host does, as the page offers them.
  const offered = waiting.choices.length ? waiting.choices : ["once", "deny"]
  if (!offered.includes(choice)) return false
  await respond(connection, waiting, choice)
  return true
}
