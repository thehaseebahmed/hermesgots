import { MAX_CHAT_VALUE_BYTES, MAX_ITEM_ID_LENGTH } from "./types.ts"

export interface ChatEntry {
  at: number
  deleted?: true
  value?: Record<string, unknown>
}

export type ChatDoc = Record<string, ChatEntry>
export type ReadsMap = Record<string, number>

export class InvalidChatsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "InvalidChatsError"
  }
}

export class InvalidReadsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "InvalidReadsError"
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function tieKey(entry: ChatEntry): string {
  return entry.deleted ? "\uffff" : JSON.stringify(entry.value ?? null)
}

function entryWins(incoming: ChatEntry, existing: ChatEntry): boolean {
  return (
    incoming.at > existing.at ||
    (incoming.at === existing.at && tieKey(incoming) > tieKey(existing))
  )
}

function validateChatBatch(raw: unknown): ChatDoc {
  if (!isPlainObject(raw)) {
    throw new InvalidChatsError("chats must be an object")
  }
  const normalized: ChatDoc = {}
  for (const [chatId, entry] of Object.entries(raw)) {
    if (!chatId || chatId.length > MAX_ITEM_ID_LENGTH) {
      throw new InvalidChatsError("Invalid chat id")
    }
    if (!isPlainObject(entry)) {
      throw new InvalidChatsError(`Chat ${chatId} must be an object`)
    }
    const at = entry.at
    if (typeof at !== "number" || !Number.isFinite(at) || at < 0) {
      throw new InvalidChatsError(`Chat ${chatId} needs a change time`)
    }
    const moment = Math.trunc(at)
    if (entry.deleted) {
      normalized[chatId] = { at: moment, deleted: true }
      continue
    }
    const value = entry.value
    if (!isPlainObject(value)) {
      throw new InvalidChatsError(`Chat ${chatId} needs a value`)
    }
    let cleanValue: Record<string, unknown> = value
    if ("draftText" in value && value.draftAt == null) {
      cleanValue = Object.fromEntries(Object.entries(value).filter(([k]) => k !== "draftText"))
    }
    const encoded = JSON.stringify(cleanValue)
    if (Buffer.byteLength(encoded, "utf8") > MAX_CHAT_VALUE_BYTES) {
      throw new InvalidChatsError(`Chat ${chatId} is too large`)
    }
    normalized[chatId] = { at: moment, value: JSON.parse(encoded) as Record<string, unknown> }
  }
  return normalized
}

export function mergeChats(existing: ChatDoc, incomingRaw: unknown): ChatDoc {
  const incoming = validateChatBatch(incomingRaw)
  const merged: ChatDoc = { ...existing }
  for (const [chatId, entry] of Object.entries(incoming)) {
    const held = merged[chatId]
    if (!held || entryWins(entry, held)) {
      merged[chatId] = entry
    }
  }
  return merged
}

function validateReadsBatch(raw: unknown): Array<[string, number]> {
  if (!isPlainObject(raw)) {
    throw new InvalidReadsError("reads must be an object")
  }
  const rows: Array<[string, number]> = []
  for (const [itemId, at] of Object.entries(raw)) {
    if (!itemId || itemId.length > MAX_ITEM_ID_LENGTH) {
      throw new InvalidReadsError("Invalid item id")
    }
    if (typeof at !== "number" || !Number.isInteger(at) || at <= 0) {
      throw new InvalidReadsError(`Read ${itemId} needs a moment`)
    }
    rows.push([itemId, at])
  }
  return rows
}

export function mergeReads(existing: ReadsMap, incomingRaw: unknown): ReadsMap {
  const rows = validateReadsBatch(incomingRaw)
  const merged: ReadsMap = { ...existing }
  for (const [itemId, at] of rows) {
    const held = merged[itemId] ?? 0
    if (at > held) {
      merged[itemId] = at
    }
  }
  return merged
}

export function filterReadsSince(reads: ReadsMap, since: number | undefined): ReadsMap {
  if (since === undefined) return { ...reads }
  const out: ReadsMap = {}
  for (const [itemId, at] of Object.entries(reads)) {
    if (at > since) out[itemId] = at
  }
  return out
}
