import { randomBytes } from "node:crypto"
import { mergeChats, mergeReads, type ChatDoc, type ReadsMap } from "../model/merge.ts"
import { chatForRef, withMain, type ChatTarget } from "../routines/delivery.ts"
import {
  MAX_SYNC_DOC_BYTES,
  MEMBERS_TIMEOUT_MS,
  PLUGIN_PREFIX,
  SCHEMA_VERSION,
  SYNC_DOC_NAMES,
  type HostConfig,
  type KeysFile,
  type ProfileConfig,
  type SyncDocName,
  type SyncDocRecord,
  type SyncGroupState,
  type SyncMember,
  type SyncMembersFile,
} from "../model/types.ts"
import { normalizeExactAddress } from "../model/url.ts"
import {
  deleteIfExists,
  ensurePrivateDir,
  readSchemaJson,
  writeJsonAtomic,
  WriteQueue,
} from "./fs.ts"
import {
  chatsPath,
  configPath,
  keysPath,
  readsPath,
  syncDocPath,
  syncGroupPath,
  syncMembersPath,
} from "./paths.ts"

export class SyncError extends Error {
  readonly status: number
  readonly code?: string
  readonly syncServer?: string

  constructor(message: string, status = 400, options: { code?: string; syncServer?: string } = {}) {
    super(message)
    this.name = "SyncError"
    this.status = status
    this.code = options.code
    this.syncServer = options.syncServer
  }
}

interface ChatsFile {
  schema: number
  chats: ChatDoc
}

interface ReadsFile {
  schema: number
  reads: ReadsMap
}

export function checkSyncDocName(name: string): SyncDocName {
  if (!(SYNC_DOC_NAMES as readonly string[]).includes(name)) {
    throw new SyncError("Unknown document", 400)
  }
  return name as SyncDocName
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SyncError(`Missing ${field}`, 400)
  }
  return value.trim()
}

function requiredAddress(value: unknown, field: string): string {
  const normalized = normalizeExactAddress(value)
  if (!normalized) {
    throw new SyncError(`Invalid ${field}`, 400)
  }
  return normalized
}

export function generateKey(): string {
  return randomBytes(32).toString("hex")
}

export class HostStore {
  readonly home: string
  #queue = new WriteQueue()
  #fetchFn: typeof fetch

  private constructor(home: string, fetchFn: typeof fetch) {
    this.home = home
    this.#fetchFn = fetchFn
  }

  static async open(home: string, options: { fetch?: typeof fetch } = {}): Promise<HostStore> {
    await ensurePrivateDir(home)
    return new HostStore(home, options.fetch ?? fetch)
  }

  async readConfig(): Promise<HostConfig | null> {
    return readSchemaJson<HostConfig>(configPath(this.home), SCHEMA_VERSION)
  }

  async writeConfig(config: HostConfig): Promise<void> {
    const target = configPath(this.home)
    await this.#queue.run(target, () => writeJsonAtomic(target, config))
  }

  async readKeys(): Promise<KeysFile> {
    return (
      (await readSchemaJson<KeysFile>(keysPath(this.home), SCHEMA_VERSION)) ?? {
        schema: SCHEMA_VERSION,
        keys: {},
      }
    )
  }

  async writeKeys(keys: KeysFile): Promise<void> {
    const target = keysPath(this.home)
    await this.#queue.run(target, () => writeJsonAtomic(target, keys))
  }

  async getProfile(name: string): Promise<ProfileConfig | undefined> {
    const config = await this.readConfig()
    return config?.profiles.find((p) => p.name === name)
  }

  /**
   * What the reader calls one profile's bot. The profile's own name is the address it serves at and
   * the home its sessions, worktrees and keys live in, so a rename writes the display name and
   * nothing else (ADR 0348). Answers the profile as it now stands, or undefined for a profile this
   * host does not serve.
   */
  async setDisplayName(
    profileName: string,
    displayName: string,
  ): Promise<ProfileConfig | undefined> {
    const target = configPath(this.home)
    return this.#queue.run(target, async () => {
      const config = await this.readConfig()
      const held = config?.profiles.find((p) => p.name === profileName)
      if (!config || !held) return undefined
      const named: ProfileConfig = { ...held, displayName }
      await writeJsonAtomic(target, {
        ...config,
        profiles: config.profiles.map((p) => (p.name === profileName ? named : p)),
      } satisfies HostConfig)
      return named
    })
  }

  async readSyncDoc(name: string): Promise<{ etag: string; data: Record<string, unknown> } | null> {
    const docName = checkSyncDocName(name)
    const doc = await readSchemaJson<SyncDocRecord>(syncDocPath(this.home, docName), SCHEMA_VERSION)
    if (!doc) return null
    return { etag: doc.etag, data: doc.data }
  }

  async writeSyncDoc(
    name: string,
    data: unknown,
    etag: string | undefined,
  ): Promise<{ etag: string }> {
    const docName = checkSyncDocName(name)
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new SyncError("Invalid data", 400)
    }
    const encoded = JSON.stringify(data)
    if (Buffer.byteLength(encoded, "utf8") > MAX_SYNC_DOC_BYTES) {
      throw new SyncError("Document too large", 413)
    }
    const target = syncDocPath(this.home, docName)
    return this.#queue.run(target, async () => {
      const existing = await readSchemaJson<SyncDocRecord>(target, SCHEMA_VERSION)
      if (etag) {
        if (!existing || existing.etag !== etag) {
          throw new SyncError("Changed since it was read", 412)
        }
      } else if (existing) {
        throw new SyncError("Changed since it was read", 412)
      }
      const nextEtag = randomBytes(16).toString("hex")
      await writeJsonAtomic(target, {
        schema: SCHEMA_VERSION,
        etag: nextEtag,
        data: JSON.parse(encoded) as Record<string, unknown>,
        updatedAt: Date.now(),
      } satisfies SyncDocRecord)
      return { etag: nextEtag }
    })
  }

  async deleteSyncDoc(name: string): Promise<void> {
    const docName = checkSyncDocName(name)
    const target = syncDocPath(this.home, docName)
    await this.#queue.run(target, () => deleteIfExists(target))
  }

  async getSyncGroup(): Promise<{ hostId: string | null; group: string | null }> {
    const state = await readSchemaJson<SyncGroupState>(syncGroupPath(this.home), SCHEMA_VERSION)
    if (!state) return { hostId: null, group: null }
    return { hostId: state.hostId, group: state.group }
  }

  async mintSyncGroup(): Promise<{ hostId: string; group: string }> {
    const target = syncGroupPath(this.home)
    return this.#queue.run(target, async () => {
      const held = await readSchemaJson<SyncGroupState>(target, SCHEMA_VERSION)
      if (held?.group && held.syncServer) {
        throw new SyncError("This host belongs to another sync group.", 409, {
          code: "another_group",
          syncServer: held.syncServer,
        })
      }
      const hostId = held?.hostId ?? randomBytes(16).toString("hex")
      const group = held?.group ?? randomBytes(24).toString("base64url")
      await writeJsonAtomic(target, {
        schema: SCHEMA_VERSION,
        hostId,
        group,
        syncServer: null,
      } satisfies SyncGroupState)
      return { hostId, group }
    })
  }

  async joinSyncGroup(
    rawGroup: unknown,
    rawSyncServer: unknown,
    rawAddress: unknown,
  ): Promise<{ hostId: string; group: string; peers: SyncMember[] }> {
    const group = requiredText(rawGroup, "group")
    const syncServer = requiredAddress(rawSyncServer, "syncServer")
    const address = requiredAddress(rawAddress, "address")
    const target = syncGroupPath(this.home)

    const { hostId } = await this.#queue.run(target, async () => {
      const held = await readSchemaJson<SyncGroupState>(target, SCHEMA_VERSION)
      if (held?.group && held.group !== group) {
        const config = await this.readConfig()
        throw new SyncError("This host belongs to another sync group.", 409, {
          code: "another_group",
          syncServer: held.syncServer ?? config?.url ?? undefined,
        })
      }
      const nextHostId = held?.hostId ?? randomBytes(16).toString("hex")
      if (!held?.group) {
        await writeJsonAtomic(target, {
          schema: SCHEMA_VERSION,
          hostId: nextHostId,
          group,
          syncServer,
        } satisfies SyncGroupState)
      }
      return { hostId: nextHostId }
    })

    const defaultProfile = await this.getProfile("default")
    const peers = await this.#callMembers(syncServer, {
      group,
      hostId,
      name: defaultProfile?.displayName ?? "Gots",
      address,
    })
    return { hostId, group, peers }
  }

  async #callMembers(
    syncServer: string,
    payload: { group: string; hostId: string; name: string; address: string },
  ): Promise<SyncMember[]> {
    try {
      const response = await this.#fetchFn(`${syncServer}${PLUGIN_PREFIX}/sync/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": "gots-cli" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(MEMBERS_TIMEOUT_MS),
      })
      if (!response.ok) return []
      const answer = (await response.json()) as { members?: unknown }
      if (!Array.isArray(answer.members)) return []
      const out: SyncMember[] = []
      for (const row of answer.members) {
        if (!row || typeof row !== "object") continue
        const rec = row as Record<string, unknown>
        if (
          typeof rec.hostId === "string" &&
          typeof rec.name === "string" &&
          typeof rec.address === "string"
        ) {
          out.push({ hostId: rec.hostId, name: rec.name, address: rec.address })
        }
      }
      return out
    } catch {
      return []
    }
  }

  async recordMember(
    rawGroup: unknown,
    rawHostId: unknown,
    rawName: unknown,
    rawAddress: unknown,
  ): Promise<SyncMember[]> {
    const group = requiredText(rawGroup, "group")
    const hostId = requiredText(rawHostId, "hostId")
    const name = rawName === undefined || rawName === null ? "" : rawName
    if (typeof name !== "string") {
      throw new SyncError("Invalid name", 400)
    }
    const address = requiredAddress(rawAddress, "address")

    const groupState = await readSchemaJson<SyncGroupState>(
      syncGroupPath(this.home),
      SCHEMA_VERSION,
    )
    if (!groupState || groupState.group !== group || groupState.syncServer !== null) {
      throw new SyncError("Unknown sync group", 404, { code: "unknown_group" })
    }

    const target = syncMembersPath(this.home)
    return this.#queue.run(target, async () => {
      const file = (await readSchemaJson<SyncMembersFile>(target, SCHEMA_VERSION)) ?? {
        schema: SCHEMA_VERSION,
        members: {},
      }
      const list = [...(file.members[group] ?? [])]
      const idx = list.findIndex((m) => m.hostId === hostId)
      const member: SyncMember = { hostId, name, address }
      if (idx >= 0) {
        list[idx] = member
      } else {
        list.push(member)
      }
      list.sort((a, b) => a.hostId.localeCompare(b.hostId))
      file.members[group] = list
      await writeJsonAtomic(target, file)
      return list
    })
  }

  async listMembers(group: string): Promise<SyncMember[]> {
    const file = await readSchemaJson<SyncMembersFile>(syncMembersPath(this.home), SCHEMA_VERSION)
    return file?.members[group] ?? []
  }

  async readChats(profileName: string): Promise<ChatDoc> {
    const file = await readSchemaJson<ChatsFile>(chatsPath(this.home, profileName), SCHEMA_VERSION)
    return file?.chats ?? {}
  }

  async #withMain(profileName: string, chats: ChatDoc, now: number): Promise<ChatDoc> {
    return withMain((await this.readConfig())?.url ?? "", profileName, chats, now)
  }

  /** The list a device is answered with, holding one Main always: the bot's own is made if missing. */
  async listChats(profileName: string): Promise<ChatDoc> {
    const chats = await this.readChats(profileName)
    const whole = await this.#withMain(profileName, chats, Date.now())
    return whole === chats ? chats : this.mergeProfileChats(profileName, {})
  }

  async mergeProfileChats(profileName: string, incoming: unknown): Promise<ChatDoc> {
    const target = chatsPath(this.home, profileName)
    return this.#queue.run(target, async () => {
      const existing = (await readSchemaJson<ChatsFile>(target, SCHEMA_VERSION))?.chats ?? {}
      const merged = await this.#withMain(profileName, mergeChats(existing, incoming), Date.now())
      await writeJsonAtomic(target, { schema: SCHEMA_VERSION, chats: merged } satisfies ChatsFile)
      return merged
    })
  }

  /**
   * The chat a routine's answer lands in (`routines/delivery.ts`), making the bot's own Main when
   * none is flagged, so the first answer still has a place to stand.
   */
  async routineChat(profileName: string, ref: string, now: number): Promise<ChatTarget> {
    const target = chatsPath(this.home, profileName)
    return this.#queue.run(target, async () => {
      const chats = (await readSchemaJson<ChatsFile>(target, SCHEMA_VERSION))?.chats ?? {}
      const found = chatForRef(chats, ref)
      if (found) return found
      const minted = await this.#withMain(profileName, chats, now)
      await writeJsonAtomic(target, {
        schema: SCHEMA_VERSION,
        chats: minted,
      } satisfies ChatsFile)
      return chatForRef(minted, ref)!
    })
  }

  /**
   * Moves a chat to the top of the bot's list, as a message in it would: the record's `updatedAt`
   * and its change clock, dated past the clock it had so every device's merge takes it.
   */
  async touchChat(profileName: string, chatId: string, now: number): Promise<void> {
    const target = chatsPath(this.home, profileName)
    await this.#queue.run(target, async () => {
      const chats = (await readSchemaJson<ChatsFile>(target, SCHEMA_VERSION))?.chats ?? {}
      const entry = chats[chatId]
      if (!entry || entry.deleted || !entry.value) return
      chats[chatId] = {
        at: Math.max(entry.at + 1, now),
        value: { ...entry.value, updatedAt: Math.max(now, Number(entry.value.updatedAt) || 0) },
      }
      await writeJsonAtomic(target, { schema: SCHEMA_VERSION, chats } satisfies ChatsFile)
    })
  }

  async readReads(profileName: string): Promise<ReadsMap> {
    const file = await readSchemaJson<ReadsFile>(readsPath(this.home, profileName), SCHEMA_VERSION)
    return file?.reads ?? {}
  }

  async mergeProfileReads(profileName: string, incoming: unknown): Promise<ReadsMap> {
    const target = readsPath(this.home, profileName)
    return this.#queue.run(target, async () => {
      const existing = (await readSchemaJson<ReadsFile>(target, SCHEMA_VERSION))?.reads ?? {}
      const merged = mergeReads(existing, incoming)
      await writeJsonAtomic(target, { schema: SCHEMA_VERSION, reads: merged } satisfies ReadsFile)
      return merged
    })
  }
}
