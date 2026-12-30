import { randomBytes } from "node:crypto"
import type { HelperEvent } from "../agents/types.ts"
import type { Clock } from "../model/runs.ts"
import { SCHEMA_VERSION } from "../model/types.ts"
import { readSchemaJson, writeJsonAtomic, WriteQueue } from "../store/fs.ts"
import { sessionHelpersPath } from "../store/paths.ts"
import type { RunStore } from "./store.ts"

/**
 * A chat's helpers: the subagents its turns set to work, listed the way the Gots plugin lists a
 * session's children (`GET sessions/{id}/agents`, `app-next/src/chat-next/agents.ts`), and each one's
 * own transcript, a session of its own (`<chat>.helper.<call>`) that the helper sheet reads like a chat.
 */

export type HelperStatus = "running" | "completed" | "failed" | "stopped"

export interface HelperRecord {
  /** The helper's own session, which its card opens. */
  id: string
  tool_call_id: string
  goal: string
  model?: string
  /** Unix seconds, as the plugin's rows carry them. */
  started_at: number
  ended_at: number | null
  end_reason: string | null
  tool_calls: number
  status: HelperStatus
  background?: boolean
  /** The service process that started it: one a restart left behind is no longer running. */
  boot: string
}

interface HelpersFile {
  schema: number
  helpers: HelperRecord[]
}

/** The helper's own session id: its chat's and the call's, kept inside the host's id rules. */
export function helperSessionId(chatSessionId: string, toolCallId: string): string {
  const call = toolCallId.replace(/[^A-Za-z0-9._-]/g, "-")
  const id = `${chatSessionId}.helper.${call}`
  return id.length <= 128 ? id : `helper.${call}`.slice(0, 128)
}

/** A helper as the app reads one: what a restart left marked running is stopped. */
export interface HelperRow {
  id: string
  goal: string
  model?: string
  started_at: number
  ended_at: number | null
  end_reason: string | null
  tool_calls: number
  status: HelperStatus
}

export class HelperStore {
  #runStore: RunStore
  #clock: Clock
  #boot = randomBytes(8).toString("hex")
  #queue = new WriteQueue()
  #chains = new Map<string, Promise<void>>()
  #running = new Map<string, Set<string>>()

  constructor(runStore: RunStore, clock: Clock) {
    this.#runStore = runStore
    this.#clock = clock
  }

  /** Records one event, in the order its chat's events came. */
  record(profile: string, sessionId: string, event: HelperEvent): Promise<void> {
    const key = `${profile}\0${sessionId}`
    const prev = this.#chains.get(key) ?? Promise.resolve()
    const next = prev
      .then(() => this.#apply(profile, sessionId, event))
      .catch((err) => {
        console.warn("[gots] couldn't record a helper's step:", err)
      })
    this.#chains.set(key, next)
    void next.finally(() => {
      if (this.#chains.get(key) === next) this.#chains.delete(key)
    })
    return next
  }

  /** Waits for every event recorded so far, for a reader that must see them. */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.#chains.values()])
  }

  /** How many helpers are at work in each of a profile's chats. */
  runningBySession(profile: string): Record<string, number> {
    const out: Record<string, number> = {}
    for (const [key, ids] of this.#running) {
      const [owner, sessionId] = key.split("\0")
      if (owner === profile && ids.size > 0 && sessionId) out[sessionId] = ids.size
    }
    return out
  }

  async list(profile: string, sessionId: string): Promise<HelperRow[]> {
    const file = await this.#read(profile, sessionId)
    return file.helpers.map((helper) => ({
      id: helper.id,
      goal: helper.goal,
      ...(helper.model ? { model: helper.model } : {}),
      started_at: helper.started_at,
      ended_at: helper.ended_at,
      end_reason: helper.end_reason,
      tool_calls: helper.tool_calls,
      status: helper.status === "running" && helper.boot !== this.#boot ? "stopped" : helper.status,
    }))
  }

  async #read(profile: string, sessionId: string): Promise<HelpersFile> {
    return (
      (await readSchemaJson<HelpersFile>(
        sessionHelpersPath(this.#runStore.home, profile, sessionId),
        SCHEMA_VERSION,
      )) ?? { schema: SCHEMA_VERSION, helpers: [] }
    )
  }

  async #mutate<T>(
    profile: string,
    sessionId: string,
    fn: (file: HelpersFile) => T | undefined,
  ): Promise<T | undefined> {
    const target = sessionHelpersPath(this.#runStore.home, profile, sessionId)
    return this.#queue.run(target, async () => {
      const file = await this.#read(profile, sessionId)
      const result = fn(file)
      if (result !== undefined) await writeJsonAtomic(target, file)
      return result
    })
  }

  #mark(profile: string, sessionId: string, id: string, running: boolean) {
    const key = `${profile}\0${sessionId}`
    const ids = this.#running.get(key) ?? new Set<string>()
    if (running) ids.add(id)
    else ids.delete(id)
    if (ids.size > 0) this.#running.set(key, ids)
    else this.#running.delete(key)
  }

  async #apply(profile: string, sessionId: string, event: HelperEvent): Promise<void> {
    const child = helperSessionId(sessionId, event.toolCallId)
    const nowSec = Math.floor(this.#clock.now() / 1000)
    switch (event.type) {
      case "started": {
        const made = await this.#mutate(profile, sessionId, (file) => {
          if (file.helpers.some((h) => h.tool_call_id === event.toolCallId)) return undefined
          file.helpers.push({
            id: child,
            tool_call_id: event.toolCallId,
            goal: event.goal,
            ...(event.model ? { model: event.model } : {}),
            started_at: nowSec,
            ended_at: null,
            end_reason: null,
            tool_calls: 0,
            status: "running",
            ...(event.background ? { background: true } : {}),
            boot: this.#boot,
          })
          return true
        })
        if (!made) return
        this.#mark(profile, sessionId, child, true)
        await this.#runStore.ensureSessionMeta(profile, child, event.goal)
        await this.#runStore.appendRow(profile, child, { role: "user", content: event.prompt })
        return
      }
      case "backgrounded":
        await this.#mutate(profile, sessionId, (file) => {
          const helper = file.helpers.find((h) => h.tool_call_id === event.toolCallId)
          if (!helper || helper.background) return undefined
          helper.background = true
          return true
        })
        return
      case "progress":
        await this.#mutate(profile, sessionId, (file) => {
          const helper = file.helpers.find((h) => h.tool_call_id === event.toolCallId)
          if (!helper || event.toolCalls <= helper.tool_calls) return undefined
          helper.tool_calls = event.toolCalls
          return true
        })
        return
      case "text":
        await this.#runStore.appendRow(profile, child, {
          role: "assistant",
          content: event.text,
          finish_reason: "stop",
        })
        return
      case "tool_started":
        await this.#mutate(profile, sessionId, (file) => {
          const helper = file.helpers.find((h) => h.tool_call_id === event.toolCallId)
          if (!helper) return undefined
          helper.tool_calls += 1
          return true
        })
        await this.#runStore.appendRow(profile, child, {
          role: "assistant",
          content: "",
          tool_calls: [
            { id: event.callId, function: { name: event.tool, arguments: event.argumentsJson } },
          ],
          finish_reason: "tool_calls",
        })
        return
      case "tool_completed":
        await this.#runStore.appendRow(profile, child, {
          role: "tool",
          content: event.result,
          tool_call_id: event.callId,
        })
        return
      case "ended": {
        const ended = await this.#mutate(profile, sessionId, (file) => {
          const helper = file.helpers.find((h) => h.tool_call_id === event.toolCallId)
          if (!helper || helper.status !== "running") return undefined
          helper.status = event.status
          helper.ended_at = nowSec
          helper.end_reason = event.status
          if (event.toolCalls !== undefined && event.toolCalls > helper.tool_calls) {
            helper.tool_calls = event.toolCalls
          }
          return true
        })
        if (!ended) return
        this.#mark(profile, sessionId, child, false)
        // A helper whose words weren't forwarded still says what it came back with.
        const rows = await this.#runStore.readRows(profile, child)
        const said = rows.some((row) => row.role === "assistant" && row.content.trim())
        if (!said && event.result?.trim()) {
          await this.#runStore.appendRow(profile, child, {
            role: "assistant",
            content: event.result,
            finish_reason: "stop",
          })
        }
        return
      }
    }
  }
}
