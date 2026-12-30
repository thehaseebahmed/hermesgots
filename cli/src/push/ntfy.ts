/**
 * ntfy: the same news as a push, published to a topic the user's phone subscribes to — the CLI's
 * copy of `plugin/ntfy.py`. A Hermes host shares the server and token with Hermes's own ntfy
 * platform; a CLI host has no Hermes, so it keeps all three (server, token and topic) in the
 * profile's private `push.json`. The routes answer the same shape either way.
 */
import { createHash } from "node:crypto"
import {
  cleanCategories,
  CATEGORIES,
  LEGACY_CATEGORIES,
  wantsCategory,
  type Kind,
} from "./notice.ts"
import { SEND_TIMEOUT_MS, type Fetch } from "./webpush.ts"

export const DEFAULT_SERVER = "https://ntfy.sh"
const MAX_DEVICES = 20
const DEFAULT_PRIORITY = 3
/** ntfy's own rule for a topic and for a sequence id. */
const TOPIC = /^[-_A-Za-z0-9]{1,64}$/
/** A token rides in a header: printable ASCII with no spaces. */
const TOKEN = /^[\x21-\x7e]{1,512}$/
const DEVICE = /^[A-Za-z0-9-]{1,64}$/

export interface NtfyRecord {
  topic?: string
  server?: string
  token?: string
  devices?: string[]
  categories?: string[]
  priorities?: Record<string, number>
}

export class NtfyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "NtfyError"
  }
}

/**
 * An http(s) address with any path it sits under, and nothing else (no user, query or fragment):
 * `link.base_address(exact=True)` on a Hermes host. Which servers are reachable is the host
 * network's business, so a LAN or plain-http server is taken; the caller holds the bot's key.
 */
export function baseAddress(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim() || /\s/.test(value.trim())) return undefined
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return undefined
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined
  if (url.username || url.password || url.search || url.hash || value.includes("?"))
    return undefined
  if (value.includes("#")) return undefined
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "")
}

/** The whole target as it stands, with the default server where none was set. */
export function held(
  record: NtfyRecord | undefined,
): NtfyRecord & { server: string; server_set: boolean } {
  const value = record ?? {}
  return {
    ...value,
    server: (value.server || DEFAULT_SERVER).replace(/\/+$/, ""),
    server_set: Boolean(value.server),
  }
}

/** Where this profile publishes, or undefined while it has no topic. */
export function target(record: NtfyRecord | undefined) {
  return record?.topic ? held(record) : undefined
}

function priorities(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const out: Record<string, number> = {}
  for (const category of CATEGORIES) {
    const level = (value as Record<string, unknown>)[category]
    if (typeof level === "number" && Number.isInteger(level) && level >= 1 && level <= 5) {
      out[category] = level
    }
  }
  return out
}

/** Writes what the body names, and that a device chose this target. Throws `NtfyError`. */
export function setTarget(
  record: NtfyRecord | undefined,
  body: Record<string, unknown>,
): NtfyRecord {
  const value: NtfyRecord = { ...record }
  if ("topic" in body) {
    if (typeof body.topic !== "string" || !TOPIC.test(body.topic)) {
      throw new NtfyError("Not an ntfy topic.")
    }
    value.topic = body.topic
  }
  if ("server" in body) {
    if (body.server === "" || body.server === null) {
      delete value.server
    } else {
      const server = baseAddress(body.server)
      if (!server) throw new NtfyError("Not an ntfy server address.")
      value.server = server
    }
  }
  const token = body.token
  if (token !== undefined && token !== null) {
    if (typeof token !== "string" || !TOKEN.test(token)) {
      throw new NtfyError("Not an ntfy access token.")
    }
    value.token = token
  }
  const device = body.device
  if (device !== undefined && device !== null) {
    if (typeof device !== "string" || !DEVICE.test(device)) throw new NtfyError("Not a device.")
    if (!value.topic) throw new NtfyError("Set this bot's ntfy topic first.")
    const devices = [...(value.devices ?? []).filter((d) => d !== device), device]
    value.devices = devices.slice(-MAX_DEVICES)
  }
  const categories = cleanCategories(body.categories)
  if (categories !== undefined) value.categories = categories
  const levels = priorities(body.priorities)
  if (Object.keys(levels).length) value.priorities = levels
  return value
}

/**
 * A device stops using ntfy, and the target stays the bot's. With no device named, the topic and
 * its phones go; the server and token stay, as a Hermes host keeps Hermes's.
 */
export function remove(record: NtfyRecord | undefined, device?: string): NtfyRecord | undefined {
  if (!record) return undefined
  if (!device) {
    const { server, token } = record
    const kept: NtfyRecord = { ...(server ? { server } : {}), ...(token ? { token } : {}) }
    return Object.keys(kept).length ? kept : undefined
  }
  return { ...record, devices: (record.devices ?? []).filter((d) => d !== device) }
}

/** The target as the app may read it: never the token, only whether there is one. */
export function publicView(record: NtfyRecord | undefined, device?: string) {
  const value = held(record)
  const devices = (value.devices ?? []).filter((d) => typeof d === "string")
  return {
    object: "gots.push_ntfy",
    configured: Boolean(value.topic),
    server: value.server,
    server_set: value.server_set,
    topic: value.topic ?? null,
    token_set: Boolean(value.token),
    categories: value.categories ?? null,
    devices: devices.length,
    joined: Boolean(device && devices.includes(device)),
  }
}

export function wants(record: NtfyRecord, category: string): boolean {
  return wantsCategory(record.categories ?? LEGACY_CATEGORIES, category)
}

/** What a tap opens: the app, told the kind and the id, which it turns into a screen itself. */
export function click(kind: string, sessionId: string): string {
  return `gots://open?${new URLSearchParams({ kind, id: sessionId }).toString()}`
}

/** The id that links a topic's notifications about one thing, which a clear names to dismiss it. */
export function sequenceId(category: string, sessionId: string): string {
  return createHash("sha256")
    .update(`${category}:${sessionId}`)
    .digest()
    .subarray(0, 18)
    .toString("base64url")
}

/** The JSON a publish posts: the notice's title over its body, or the kind's own line. */
export function message(
  record: NtfyRecord & { topic: string },
  kind: Kind,
  category: string,
  sessionId: string,
  notice: { title?: string; body?: string },
): Record<string, unknown> {
  return {
    topic: record.topic,
    title: notice.title?.trim() || kind.untitled || "Gots",
    message: notice.body?.trim() || kind.words,
    priority: record.priorities?.[category] ?? DEFAULT_PRIORITY,
    click: click(kind.name, sessionId),
    sequence_id: sequenceId(category, sessionId),
  }
}

/** A `user:pass` token is Basic, anything else Bearer, as Hermes's own ntfy platform reads it. */
export function authHeader(token: string | undefined): Record<string, string> {
  const value = token?.trim()
  if (!value) return {}
  if (value.includes(":")) {
    return { Authorization: `Basic ${Buffer.from(value).toString("base64")}` }
  }
  return { Authorization: `Bearer ${value}` }
}

async function status(fetchImpl: Fetch, url: string, init: RequestInit): Promise<number | null> {
  try {
    const response = await fetchImpl(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
    await response.body?.cancel().catch(() => {})
    return response.status
  } catch {
    return null
  }
}

/** One message to the topic, with the picture a phone draws beside it. */
export function publish(
  fetchImpl: Fetch,
  record: { server: string; token?: string },
  body: Record<string, unknown>,
  icon?: string,
): Promise<number | null> {
  return status(fetchImpl, `${record.server}/`, {
    method: "POST",
    headers: {
      ...authHeader(record.token),
      "Content-Type": "application/json",
      ...(icon ? { "X-Icon": icon } : {}),
    },
    body: JSON.stringify(body),
  })
}

/** One clear to the topic: every subscribed client drops that notification. */
export function publishClear(
  fetchImpl: Fetch,
  record: { server: string; topic: string; token?: string },
  sequence: string,
): Promise<number | null> {
  return status(fetchImpl, `${record.server}/${record.topic}/${sequence}/clear`, {
    method: "PUT",
    headers: authHeader(record.token),
  })
}
