import { appendFile, readdir, readFile, rename } from "node:fs/promises"
import path from "node:path"
import {
  EVENT_RETENTION_MS,
  isTerminalRunStatus,
  type Clock,
  type GotsRunEvent,
  type RoutineNote,
  type RunMeta,
  type SessionMeta,
  type TranscriptRow,
} from "../model/runs.ts"
import { SCHEMA_VERSION } from "../model/types.ts"
import {
  deleteIfExists,
  ensurePrivateDir,
  readSchemaJson,
  repairTrailingJsonl,
  StorageCorruptionError,
  writeJsonAtomic,
  WriteQueue,
} from "../store/fs.ts"
import {
  chatsWorkDir,
  idempotencyPath,
  runEventsPath,
  runMetaPath,
  runsRoot,
  sessionMetaPath,
  sessionRowsPath,
  sessionsRoot,
} from "../store/paths.ts"

/** How many routine answers a chat keeps for its next turn: a backlog older than this is history. */
const MAX_ROUTINE_NOTES = 3

interface IdempotencyFile {
  schema: number
  keys: Record<string, string>
}

async function readJsonl<T>(filePath: string): Promise<T[]> {
  let raw: string
  try {
    raw = await readFile(filePath, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return []
    throw err
  }
  const out: T[] = []
  for (const line of raw.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    out.push(JSON.parse(trimmed) as T)
  }
  return out
}

async function listDirs(dirPath: string): Promise<string[]> {
  try {
    const entries = await readdir(dirPath, { withFileTypes: true })
    return entries.filter((e) => e.isDirectory()).map((e) => e.name)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return []
    throw err
  }
}

export class RunStore {
  readonly home: string
  #queue = new WriteQueue()
  #clock: Clock

  constructor(home: string, clock: Clock) {
    this.home = home
    this.#clock = clock
  }

  async ensureChatWorkDir(sessionId: string): Promise<string> {
    const dir = chatsWorkDir(this.home, sessionId)
    await ensurePrivateDir(dir)
    return dir
  }

  async getIdempotencyRun(profile: string, key: string): Promise<string | undefined> {
    const file = await readSchemaJson<IdempotencyFile>(
      idempotencyPath(this.home, profile),
      SCHEMA_VERSION,
    )
    return file?.keys[key]
  }

  async listIdempotencyKeys(profile: string): Promise<Record<string, string>> {
    try {
      const file = await readSchemaJson<IdempotencyFile>(
        idempotencyPath(this.home, profile),
        SCHEMA_VERSION,
      )
      return file?.keys ? { ...file.keys } : {}
    } catch (err) {
      console.warn(`[gots] ignoring unreadable idempotency file for ${profile}:`, err)
      return {}
    }
  }

  async setIdempotencyRun(profile: string, key: string, runId: string): Promise<void> {
    const target = idempotencyPath(this.home, profile)
    await this.#queue.run(target, async () => {
      const file = (await readSchemaJson<IdempotencyFile>(target, SCHEMA_VERSION)) ?? {
        schema: SCHEMA_VERSION,
        keys: {},
      }
      file.keys[key] = runId
      await writeJsonAtomic(target, file)
    })
  }

  async readSessionMeta(profile: string, sessionId: string): Promise<SessionMeta | null> {
    return readSchemaJson<SessionMeta>(
      sessionMetaPath(this.home, profile, sessionId),
      SCHEMA_VERSION,
    )
  }

  async writeSessionMeta(profile: string, meta: SessionMeta): Promise<void> {
    const target = sessionMetaPath(this.home, profile, meta.sessionId)
    await this.#queue.run(target, () => writeJsonAtomic(target, meta))
  }

  async ensureSessionMeta(
    profile: string,
    sessionId: string,
    title?: string,
  ): Promise<SessionMeta> {
    const target = sessionMetaPath(this.home, profile, sessionId)
    return this.#queue.run(target, async () => {
      const existing = await readSchemaJson<SessionMeta>(target, SCHEMA_VERSION)
      const now = this.#clock.now()
      if (existing) {
        if (!existing.title && title) {
          const updated: SessionMeta = { ...existing, title, updatedAt: now }
          await writeJsonAtomic(target, updated)
          return updated
        }
        return existing
      }
      const created: SessionMeta = {
        schema: SCHEMA_VERSION,
        sessionId,
        ...(title ? { title } : {}),
        nextRowId: 1,
        createdAt: now,
        updatedAt: now,
      }
      await writeJsonAtomic(target, created)
      return created
    })
  }

  async setAgentSessionId(
    profile: string,
    sessionId: string,
    agentSessionId: string,
  ): Promise<void> {
    const target = sessionMetaPath(this.home, profile, sessionId)
    await this.#queue.run(target, async () => {
      const existing = await readSchemaJson<SessionMeta>(target, SCHEMA_VERSION)
      if (!existing || existing.agentSessionId === agentSessionId) return
      await writeJsonAtomic(target, {
        ...existing,
        agentSessionId,
        updatedAt: this.#clock.now(),
      } satisfies SessionMeta)
    })
  }

  /** Keeps a routine's answer for the chat's next turn, the newest few only. */
  async addRoutineNote(profile: string, sessionId: string, note: RoutineNote): Promise<void> {
    const target = sessionMetaPath(this.home, profile, sessionId)
    await this.#queue.run(target, async () => {
      const existing = await readSchemaJson<SessionMeta>(target, SCHEMA_VERSION)
      if (!existing) return
      const notes = [...(existing.routineNotes ?? []), note].slice(-MAX_ROUTINE_NOTES)
      await writeJsonAtomic(target, {
        ...existing,
        routineNotes: notes,
        updatedAt: this.#clock.now(),
      } satisfies SessionMeta)
    })
  }

  /** The routine answers a chat's next turn has to hear about, cleared as they are handed over. */
  async takeRoutineNotes(profile: string, sessionId: string): Promise<RoutineNote[]> {
    const target = sessionMetaPath(this.home, profile, sessionId)
    return this.#queue.run(target, async () => {
      const existing = await readSchemaJson<SessionMeta>(target, SCHEMA_VERSION)
      const notes = existing?.routineNotes ?? []
      if (!existing || notes.length === 0) return []
      const { routineNotes: _taken, ...rest } = existing
      await writeJsonAtomic(target, { ...rest, updatedAt: this.#clock.now() } satisfies SessionMeta)
      return notes
    })
  }

  async appendRow(
    profile: string,
    sessionId: string,
    row: Omit<TranscriptRow, "id" | "timestamp">,
  ): Promise<TranscriptRow> {
    const metaFile = sessionMetaPath(this.home, profile, sessionId)
    const rowsFile = sessionRowsPath(this.home, profile, sessionId)
    return this.#queue.run(rowsFile, async () => {
      const meta = await this.#queue.run(metaFile, async () => {
        const current = (await readSchemaJson<SessionMeta>(metaFile, SCHEMA_VERSION)) ?? {
          schema: SCHEMA_VERSION,
          sessionId,
          nextRowId: 1,
          createdAt: this.#clock.now(),
          updatedAt: this.#clock.now(),
        }
        const next: SessionMeta = {
          ...current,
          nextRowId: current.nextRowId + 1,
          updatedAt: this.#clock.now(),
        }
        await writeJsonAtomic(metaFile, next)
        return { assignedId: current.nextRowId }
      })
      const full: TranscriptRow = {
        ...row,
        id: meta.assignedId,
        timestamp: this.#clock.now() / 1000,
      }
      await ensurePrivateDir(path.dirname(rowsFile))
      await appendFile(rowsFile, `${JSON.stringify(full)}\n`, { encoding: "utf8", mode: 0o600 })
      return full
    })
  }

  async readRows(profile: string, sessionId: string): Promise<TranscriptRow[]> {
    return readJsonl<TranscriptRow>(sessionRowsPath(this.home, profile, sessionId))
  }

  async readRunMeta(profile: string, runId: string): Promise<RunMeta | null> {
    return readSchemaJson<RunMeta>(runMetaPath(this.home, profile, runId), SCHEMA_VERSION)
  }

  async writeRunMeta(profile: string, meta: RunMeta): Promise<void> {
    const target = runMetaPath(this.home, profile, meta.runId)
    await this.#queue.run(target, () => writeJsonAtomic(target, meta))
  }

  async appendEvents(profile: string, runId: string, events: GotsRunEvent[]): Promise<void> {
    if (events.length === 0) return
    const target = runEventsPath(this.home, profile, runId)
    const encoded = `${events.map((e) => JSON.stringify(e)).join("\n")}\n`
    await this.#queue.run(target, async () => {
      await ensurePrivateDir(path.dirname(target))
      await appendFile(target, encoded, { encoding: "utf8", mode: 0o600 })
    })
  }

  async readEvents(profile: string, runId: string): Promise<GotsRunEvent[]> {
    return readJsonl<GotsRunEvent>(runEventsPath(this.home, profile, runId))
  }

  async repairAndListRuns(profile: string): Promise<RunMeta[]> {
    const sRoot = sessionsRoot(this.home, profile)
    for (const dir of await listDirs(sRoot)) {
      const rowsFile = path.join(sRoot, dir, "rows.jsonl")
      try {
        await repairTrailingJsonl(rowsFile)
      } catch (err) {
        if (err instanceof StorageCorruptionError) {
          console.warn(`[gots] skipping corrupt session transcript ${rowsFile}:`, err.message)
        } else {
          console.warn(`[gots] could not repair session transcript ${rowsFile}:`, err)
        }
      }
    }
    const rRoot = runsRoot(this.home, profile)
    const metas: RunMeta[] = []
    for (const dir of await listDirs(rRoot)) {
      const eventsFile = path.join(rRoot, dir, "events.jsonl")
      const metaFile = path.join(rRoot, dir, "meta.json")
      try {
        await repairTrailingJsonl(eventsFile)
      } catch (err) {
        console.warn(`[gots] ignoring corrupt event log ${eventsFile}:`, err)
      }
      try {
        const meta = await readSchemaJson<RunMeta>(metaFile, SCHEMA_VERSION)
        if (meta) metas.push(meta)
      } catch (err) {
        console.warn(`[gots] quarantining corrupt run metadata ${metaFile}:`, err)
        await rename(metaFile, `${metaFile}.corrupt`).catch(() => {})
      }
    }
    return metas
  }

  async pruneOldEvents(profiles: string[]): Promise<number> {
    const cutoff = this.#clock.now() - EVENT_RETENTION_MS
    let pruned = 0
    for (const profile of profiles) {
      const rRoot = runsRoot(this.home, profile)
      for (const dir of await listDirs(rRoot)) {
        const metaFile = path.join(rRoot, dir, "meta.json")
        let meta: RunMeta | null
        try {
          meta = await readSchemaJson<RunMeta>(metaFile, SCHEMA_VERSION)
        } catch (err) {
          console.warn(`[gots] skipping corrupt run metadata during prune ${metaFile}:`, err)
          continue
        }
        if (!meta || !isTerminalRunStatus(meta.status) || !meta.endedAt || meta.endedAt > cutoff) {
          continue
        }
        if (meta.eventsPruned) continue
        await deleteIfExists(path.join(rRoot, dir, "events.jsonl"))
        await this.#queue.run(metaFile, () =>
          writeJsonAtomic(metaFile, { ...meta, eventsPruned: true } satisfies RunMeta),
        )
        pruned += 1
      }
    }
    return pruned
  }
}
