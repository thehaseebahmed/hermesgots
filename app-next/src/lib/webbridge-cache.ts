/**
 * A bot's WebBridge settings, kept on this device so the Browser page opens with them at once
 * instead of waiting on its host each visit. The memory entry is per connection; the device copy is
 * per bot (`webbridge:<id>`) and carries the address it was read from, never the key. Import-free
 * but for the device store, so the unit tier can read its rule.
 */
import { WEB_BRIDGE_MS } from "./freshness.ts"
import { readLocal, writeLocal } from "./local.ts"
import type { WebBridgeRecord } from "./webbridge.ts"

export interface HeldWebBridge {
  record: WebBridgeRecord
  at: number
}

const held = new Map<string, HeldWebBridge>()

/** The connection a read belongs to: a different host or key is a different bot's answer. */
export function webBridgeKey(host: { baseUrl: string; apiKey: string }) {
  return `${host.baseUrl}\n${host.apiKey}`
}

/**
 * The settings this connection answered, where they are still worth drawing: within
 * `WEB_BRIDGE_MS` of the host giving them. A caller that wants whatever is held regardless — a
 * page filling itself in before the next read lands — passes `trusted: false`.
 */
export function cachedWebBridge(
  key: string,
  { trusted = true }: { trusted?: boolean } = {},
): HeldWebBridge | undefined {
  if (!key) return undefined
  const answer = held.get(key)
  if (!answer) return undefined
  if (trusted && Date.now() - answer.at >= WEB_BRIDGE_MS) return undefined
  return answer
}

/** Keeps one answer in memory, whether or not the device copy can be written. */
export function keepMemoryWebBridge(key: string, kept: HeldWebBridge) {
  if (!key) return
  held.set(key, kept)
}

/** Keeps one answer in memory and on this device, under the bot's own storage key. */
export function keepWebBridge(
  key: string,
  storageKey: string,
  baseUrl: string,
  record: WebBridgeRecord,
) {
  if (!key) return
  const kept = { record, at: Date.now() }
  held.set(key, kept)
  try {
    writeLocal(storageKey, JSON.stringify({ baseUrl, ...kept }))
  } catch {
    // A device that can't keep the copy still has the memory entry for this page.
  }
}

/** The device copy for this bot, where the address it was read from still matches. */
export function deviceWebBridge(storageKey: string, baseUrl: string): HeldWebBridge | undefined {
  try {
    const raw = readLocal(storageKey)
    if (!raw) return undefined
    const saved = JSON.parse(raw) as { baseUrl?: unknown; record?: unknown; at?: unknown }
    if (saved.baseUrl !== baseUrl || typeof saved.at !== "number") return undefined
    const record = saved.record as Partial<WebBridgeRecord> | undefined
    if (!record || typeof record !== "object" || typeof record.mode !== "string") return undefined
    if (typeof record.url !== "string" || typeof record.scripts !== "boolean") return undefined
    return { record: record as WebBridgeRecord, at: saved.at }
  } catch {
    return undefined
  }
}
