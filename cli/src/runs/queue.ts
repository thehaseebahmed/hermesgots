import { randomUUID } from "node:crypto"
import { InvalidRunInputError, type Clock } from "../model/runs.ts"
import { SCHEMA_VERSION } from "../model/types.ts"
import { readSchemaJson, writeJsonAtomic, WriteQueue } from "../store/fs.ts"
import { queuePath } from "../store/paths.ts"

export const KEEP_SENT_MS = 60 * 60 * 1000
export const FORGET_SENT_MS = 24 * 60 * 60 * 1000
export const MAX_QUEUE_TEXT = 100_000

export interface QueuedAttachment {
  name: string
  type: string
  size: number
  path?: string
}

/** A queued message keeps at most this many files, as the app's composer does. */
export const MAX_QUEUED_FILES = 10

/** The fields a queued item keeps of each file it carries (the plugin's `outbox.clean_files`). */
export function cleanQueuedFiles(files: Array<Record<string, unknown>>): QueuedAttachment[] {
  return files.slice(0, MAX_QUEUED_FILES).map((file) => ({
    name: typeof file.name === "string" ? file.name.slice(0, 200) : "file",
    type: typeof file.type === "string" ? file.type.slice(0, 200) : "application/octet-stream",
    size: typeof file.size === "number" && Number.isFinite(file.size) ? file.size : 0,
    ...(typeof file.path === "string" ? { path: file.path.slice(0, 4096) } : {}),
  }))
}

export interface QueuedItem {
  id: string
  session_id: string
  position: number
  text: string
  attachments: QueuedAttachment[]
  body: Record<string, unknown>
  created_at: number
  run_id: string | null
  sent_at: number | null
  error: string | null
}

interface SessionQueueState {
  paused: boolean
  items: QueuedItem[]
}

interface QueueFile {
  schema: number
  sessions: Record<string, SessionQueueState>
}

function emptyFile(): QueueFile {
  return { schema: SCHEMA_VERSION, sessions: {} }
}

function getSession(file: QueueFile, sessionId: string): SessionQueueState {
  let state = file.sessions[sessionId]
  if (!state) {
    state = { paused: false, items: [] }
    file.sessions[sessionId] = state
  }
  return state
}

function pruneOldSent(state: SessionQueueState, now: number): void {
  const cutoff = now - FORGET_SENT_MS
  state.items = state.items.filter(
    (item) => item.run_id === null || item.sent_at === null || item.sent_at >= cutoff,
  )
}

export class QueueStore {
  readonly home: string
  #queue = new WriteQueue()
  #clock: Clock

  constructor(home: string, clock: Clock) {
    this.home = home
    this.#clock = clock
  }

  async #read(profile: string): Promise<QueueFile> {
    return (
      (await readSchemaJson<QueueFile>(queuePath(this.home, profile), SCHEMA_VERSION)) ??
      emptyFile()
    )
  }

  async readQueue(
    profile: string,
    sessionId: string,
  ): Promise<{ items: QueuedItem[]; sent: QueuedItem[]; paused: boolean }> {
    const file = await this.#read(profile)
    const state = file.sessions[sessionId]
    if (!state) return { items: [], sent: [], paused: false }
    const since = this.#clock.now() - KEEP_SENT_MS
    const items = state.items
      .filter((i) => i.run_id === null)
      .sort((a, b) => a.position - b.position)
    const sent = state.items
      .filter((i) => i.run_id !== null && (i.sent_at ?? 0) >= since)
      .sort((a, b) => (a.sent_at ?? 0) - (b.sent_at ?? 0))
    return { items, sent, paused: state.paused }
  }

  async listWaitingSessions(profile: string): Promise<string[]> {
    const file = await this.#read(profile)
    return Object.entries(file.sessions)
      .filter(
        ([, state]) => !state.paused && state.items.some((i) => i.run_id === null && !i.error),
      )
      .map(([sessionId]) => sessionId)
      .sort()
  }

  async enqueue(
    profile: string,
    sessionId: string,
    text: string,
    attachments: QueuedAttachment[],
    body: Record<string, unknown>,
  ): Promise<QueuedItem> {
    if (text.length > MAX_QUEUE_TEXT) {
      throw new InvalidRunInputError("Queued message text is too long.")
    }
    const target = queuePath(this.home, profile)
    return this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = getSession(file, sessionId)
      const maxPos = state.items.reduce((max, i) => Math.max(max, i.position), 0)
      const item: QueuedItem = {
        id: `q_${randomUUID().replace(/-/g, "").slice(0, 20)}`,
        session_id: sessionId,
        position: maxPos + 1,
        text,
        attachments,
        body: { ...body, session_id: sessionId },
        created_at: this.#clock.now(),
        run_id: null,
        sent_at: null,
        error: null,
      }
      state.items.push(item)
      pruneOldSent(state, this.#clock.now())
      await writeJsonAtomic(target, file)
      return item
    })
  }

  async remove(profile: string, sessionId: string, itemId: string): Promise<boolean> {
    const target = queuePath(this.home, profile)
    return this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = file.sessions[sessionId]
      if (!state) return false
      const before = state.items.length
      state.items = state.items.filter((i) => !(i.id === itemId && i.run_id === null))
      if (state.items.length === before) return false
      await writeJsonAtomic(target, file)
      return true
    })
  }

  async promote(profile: string, sessionId: string, itemId: string): Promise<boolean> {
    const target = queuePath(this.home, profile)
    return this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = file.sessions[sessionId]
      if (!state) return false
      const item = state.items.find((i) => i.id === itemId && i.run_id === null)
      if (!item) return false
      const minPos = state.items
        .filter((i) => i.run_id === null)
        .reduce((min, i) => Math.min(min, i.position), 0)
      item.position = minPos - 1
      item.error = null
      state.paused = false
      await writeJsonAtomic(target, file)
      return true
    })
  }

  async take(profile: string, sessionId: string, itemId: string): Promise<QueuedItem | null> {
    const target = queuePath(this.home, profile)
    return this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = file.sessions[sessionId]
      if (!state) return null
      const idx = state.items.findIndex((i) => i.id === itemId && i.run_id === null)
      if (idx < 0) return null
      const [item] = state.items.splice(idx, 1)
      await writeJsonAtomic(target, file)
      return item
    })
  }

  async putBack(profile: string, sessionId: string, item: QueuedItem): Promise<void> {
    const target = queuePath(this.home, profile)
    await this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = getSession(file, sessionId)
      if (!state.items.some((i) => i.id === item.id)) {
        state.items.push(item)
        await writeJsonAtomic(target, file)
      }
    })
  }

  async requeueUnreadSteer(
    profile: string,
    sessionId: string,
    runId: string,
    text: string,
  ): Promise<boolean> {
    const target = queuePath(this.home, profile)
    return this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = getSession(file, sessionId)
      const prefix = `s_${runId}_`
      const id = `${prefix}${randomUUID().replace(/-/g, "").slice(0, 12)}`
      const trimmed = text.trim()
      const newItem: QueuedItem = {
        id,
        session_id: sessionId,
        position: 0,
        text: trimmed,
        attachments: [],
        body: {
          session_id: sessionId,
          input: [{ role: "user", content: trimmed }],
        },
        created_at: this.#clock.now(),
        run_id: null,
        sent_at: null,
        error: null,
      }
      const waiting = state.items
        .filter((i) => i.run_id === null)
        .sort((a, b) => a.position - b.position)
      let insertAt = 0
      for (let i = 0; i < waiting.length; i++) {
        if (waiting[i].id.startsWith(prefix)) insertAt = i + 1
      }
      waiting.splice(insertAt, 0, newItem)
      for (let i = 0; i < waiting.length; i++) {
        waiting[i].position = i + 1
      }
      const sent = state.items.filter((i) => i.run_id !== null)
      state.items = [...sent, ...waiting]
      await writeJsonAtomic(target, file)
      return true
    })
  }

  async peekHead(
    profile: string,
    sessionId: string,
  ): Promise<{ head: QueuedItem | null; paused: boolean }> {
    const file = await this.#read(profile)
    const state = file.sessions[sessionId]
    if (!state) return { head: null, paused: false }
    const waiting = state.items
      .filter((i) => i.run_id === null && !i.error)
      .sort((a, b) => a.position - b.position)
    return { head: waiting[0] ?? null, paused: state.paused }
  }

  async markSent(profile: string, sessionId: string, itemId: string, runId: string): Promise<void> {
    const target = queuePath(this.home, profile)
    await this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = file.sessions[sessionId]
      if (!state) return
      const item = state.items.find((i) => i.id === itemId)
      if (!item) return
      const now = this.#clock.now()
      item.run_id = runId
      item.sent_at = now
      item.error = null
      pruneOldSent(state, now)
      await writeJsonAtomic(target, file)
    })
  }

  async markError(
    profile: string,
    sessionId: string,
    itemId: string,
    error: string,
    pause = true,
  ): Promise<void> {
    const target = queuePath(this.home, profile)
    await this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = file.sessions[sessionId]
      if (!state) return
      const item = state.items.find((i) => i.id === itemId)
      if (!item) return
      item.error = error
      if (pause) state.paused = true
      await writeJsonAtomic(target, file)
    })
  }

  async setPaused(profile: string, sessionId: string, paused: boolean): Promise<void> {
    const target = queuePath(this.home, profile)
    await this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const state = getSession(file, sessionId)
      if (state.paused === paused) return
      state.paused = paused
      await writeJsonAtomic(target, file)
    })
  }
}
