/**
 * The host link layer: reads a `gots://link?url=&key=` deep link or a typed address and key,
 * checks the host's `/info`, makes the first host this device's sync server or joins later hosts
 * to that group, and builds the host's bot row.
 *
 * Its runtime imports are `./host-url.ts` and `./local.ts`, both import-free, so
 * `scripts/test-host-link.mjs` runs it under `node --experimental-strip-types`.
 */
import type { Profile } from "./db.ts"
import { READ_TIMEOUT_MS } from "./freshness.ts"
import { isLocalHost, isLoopbackHost, normalizeWebAddress, schemeOf } from "./host-url.ts"
import { readLocal, writeLocal } from "./local.ts"
import type { SyncServerRecord } from "./setup-step.ts"
import { HOST_UNREACHABLE, spoken } from "./words.ts"

export interface HostLinkHost {
  baseUrl: string
  apiKey: string
}

export interface HostCallOptions {
  method?: string
  body?: unknown
}

/** One plugin request to the host; throws when the host refuses it. */
export type HostLinkConnect = (
  host: HostLinkHost,
  path: string,
  options?: HostCallOptions,
) => Promise<unknown>

export interface HostLinkOptions {
  connect: HostLinkConnect
  saveBot: (bot: Profile) => Promise<void> | void
  /** Whether this is the Android or desktop app, whose page may call a local host over http. */
  app?: boolean
  /** The addresses of the hosts this device already holds. */
  linked?: string[]
}

export interface LinkedHost {
  bot: Profile
  server: SyncServerRecord
}

export class HostLinkError extends Error {
  readonly status?: number
  /** The host's own code for the refusal, such as `another_group`. */
  readonly code?: string
  /** The sync server address a 409 another-group answer carries. */
  readonly syncServer?: string

  constructor(
    message: string,
    { status, code, syncServer }: { status?: number; code?: string; syncServer?: string } = {},
  ) {
    super(
      syncServer && !message.includes(syncServer)
        ? `This host is synced with another server: ${syncServer} (its sync group is elsewhere).`
        : message,
    )
    this.name = "HostLinkError"
    this.status = status
    this.code = code
    this.syncServer = syncServer
  }
}

export function invalidAddressError() {
  return new HostLinkError("Enter a host address like https://host.example.", {
    code: "invalid_address",
  })
}

/** What a failed link says: a refused key has its own words, and a network failure says what to check. */
export function linkErrorText(reason: unknown): string {
  if (reason instanceof HostLinkError && reason.status === 401)
    return "The host didn’t accept that key."
  return spoken(reason, HOST_UNREACHABLE)
}

function anotherGroupError(syncServer?: string) {
  return new HostLinkError(
    syncServer
      ? `This host is synced with another server: ${syncServer} (its sync group is elsewhere).`
      : "This host is in another sync group.",
    {
      status: 409,
      code: "another_group",
      ...(syncServer ? { syncServer } : {}),
    },
  )
}

const SYNC_SERVER_KEY = "sync-server"

const serverListeners = new Set<() => void>()

let heldRaw: string | null | undefined
let heldServer: SyncServerRecord | null = null

function parseServer(raw: string | null): SyncServerRecord | null {
  if (!raw) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (
    typeof record.url !== "string" ||
    typeof record.key !== "string" ||
    typeof record.group !== "string" ||
    !record.url ||
    !record.key ||
    !record.group
  ) {
    return null
  }
  return { url: record.url, key: record.key, group: record.group }
}

/** This device's sync server record, or null before a host links. */
export function readSyncServer(): SyncServerRecord | null {
  const raw = readLocal(SYNC_SERVER_KEY)
  if (raw === heldRaw) return heldServer
  heldRaw = raw
  heldServer = parseServer(raw)
  return heldServer
}

/** Listens for a change to the stored sync server record. */
export function subscribeSyncServer(listener: () => void) {
  serverListeners.add(listener)
  return () => {
    serverListeners.delete(listener)
  }
}

export function writeSyncServer(record: SyncServerRecord | null) {
  writeLocal(SYNC_SERVER_KEY, record ? JSON.stringify(record) : null)
  for (const listener of serverListeners) listener()
}

/**
 * A host's address as the app stores it: scheme (https where none is typed), host and port, any
 * path under it, no trailing slash and no `/v1` API suffix; or undefined where it isn't an http(s)
 * address the sync route accepts.
 */
export function normalizeHostAddress(input: string): string | undefined {
  return normalizeWebAddress(input)
}

/** A Nous-hosted instance serves Hermes' web interface alone, so the app has nothing to call. */
function refuseNousHosted(hostname: string) {
  if (hostname.replace(/\.$/, "").endsWith(".agents.nousresearch.com"))
    throw new HostLinkError("Hosts on Nous Portal can’t be linked yet.", { code: "nous_hosted" })
}

/** Whether anything answers at `address`, even a server that refuses this page's origin. */
function answers(address: string) {
  return fetch(`${address}/health`, {
    mode: "no-cors",
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  }).then(
    () => true,
    () => false,
  )
}

/**
 * The address to link at for what was typed, refusing a host that can't be linked before anything
 * is sent to it. Where no scheme is typed and https doesn't answer, a local host is tried over
 * http, if this page may call it: `app`, a page that is not on https, or this device. One `linked`
 * over https stays there, so a slow answer never sends its key in the clear.
 */
export async function reachedAddress(
  typed: string,
  { app = false, linked = [] }: Pick<HostLinkOptions, "app" | "linked"> = {},
): Promise<string | undefined> {
  const address = normalizeHostAddress(typed)
  if (!address) return undefined
  const { hostname, origin } = new URL(address)
  refuseNousHosted(hostname)
  const mayUseHttp = app || globalThis.location?.protocol !== "https:" || isLoopbackHost(hostname)
  if (schemeOf(typed.trim()) || !isLocalHost(hostname) || !mayUseHttp) return address
  const isHeld = (host: string) => {
    const held = normalizeHostAddress(host)
    return held !== undefined && new URL(held).origin === origin
  }
  if (linked.some(isHeld)) return address
  if (await answers(address)) return address
  const plain = address.replace(/^https:/, "http:")
  return (await answers(plain)) ? plain : address
}

/** The values a `gots://link` address carries, or null for any other link. */
export function hostLinkValues(link: string): URLSearchParams | null {
  let parsed: URL
  try {
    parsed = new URL(link.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== "gots:" || parsed.hostname.toLowerCase() !== "link") return null
  if (parsed.pathname && parsed.pathname !== "/") return null
  return parsed.searchParams
}

/** The `gots://link?url=…&key=…` deep link's host address and key, or null for any other link. */
export function parseHostLink(link: string): { url: string; key: string } | null {
  const values = hostLinkValues(link)
  // A code makes it a sign-in's return, which must never link by the key beside it.
  if (!values || values.has("code")) return null
  const key = (values.get("key") ?? "").trim()
  const named = values.get("url") ?? ""
  const url = normalizeHostAddress(named)
  if (!url || !key) return null
  // At parse time an omitted scheme stays open so pasting into the form behaves like typing;
  // incoming `gots://link` confirmation pins omitted schemes to HTTPS, so HTTP-only deep links
  // must specify `http://` explicitly.
  return { url: schemeOf(named) ? url : url.replace("https://", ""), key }
}

/** The bot id a host address gets, stable across the equivalent ways the same host is written. */
export function hostBotId(address: string): string {
  return `host:${normalizeHostAddress(address) ?? address.trim()}`
}

function objectOf(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new HostLinkError(`The host's ${what} couldn't be read.`, { code: "bad_answer" })
  return value as Record<string, unknown>
}

interface HostInfo {
  profile: string
  displayName: string
  runtime?: "claude" | "codex"
  features: string[]
}

function readHostInfo(value: unknown): HostInfo {
  const info = objectOf(value, "info")
  const features = Array.isArray(info.features)
    ? info.features.filter((item): item is string => typeof item === "string")
    : []
  const runtime = info.runtime === "claude" || info.runtime === "codex" ? info.runtime : undefined
  return {
    profile: typeof info.profile === "string" ? info.profile : "",
    displayName: typeof info.display_name === "string" ? info.display_name.trim() : "",
    ...(runtime ? { runtime } : {}),
    features,
  }
}

interface GroupAnswer {
  hostId: string | undefined
  group: string | undefined
}

function readGroupAnswer(value: unknown): GroupAnswer {
  const answer = objectOf(value, "sync group")
  const hostId = answer.hostId
  const group = answer.group
  if (hostId !== undefined && hostId !== null && typeof hostId !== "string")
    throw new HostLinkError("The host's sync group couldn't be read.", { code: "bad_answer" })
  if (group !== undefined && group !== null && typeof group !== "string")
    throw new HostLinkError("The host's sync group couldn't be read.", { code: "bad_answer" })
  return {
    hostId: typeof hostId === "string" && hostId ? hostId : undefined,
    group: typeof group === "string" && group ? group : undefined,
  }
}

async function checkHost(connect: HostLinkConnect, host: HostLinkHost): Promise<HostInfo> {
  const info = readHostInfo(await connect(host, "/info", { method: "GET" }))
  if (info.profile !== "default")
    throw new HostLinkError("Only the default profile can link.", {
      code: "not_default_profile",
    })
  if (!info.features.includes("sync_host"))
    throw new HostLinkError("This host can't hold sync. Update Gots on the host.", {
      code: "not_sync_host",
    })
  return info
}

async function linkSyncServer(
  connect: HostLinkConnect,
  host: HostLinkHost,
  address: string,
  key: string,
): Promise<{ hostId: string | undefined; server: SyncServerRecord }> {
  readGroupAnswer(await connect(host, "/sync/group", { method: "GET" }))
  const minted = readGroupAnswer(await connect(host, "/sync/group", { method: "POST" }))
  if (!minted.group)
    throw new HostLinkError("The host answered no sync group.", { code: "bad_answer" })
  const server: SyncServerRecord = { url: address, key, group: minted.group }
  writeSyncServer(server)
  return { hostId: minted.hostId, server }
}

async function joinSyncServer(
  connect: HostLinkConnect,
  host: HostLinkHost,
  server: SyncServerRecord,
  address: string,
): Promise<{ hostId: string | undefined; server: SyncServerRecord }> {
  const current = readGroupAnswer(await connect(host, "/sync/group", { method: "GET" }))
  if (current.group && current.group !== server.group) throw anotherGroupError()
  let hostId: string | undefined
  let group: string | undefined = current.group
  if (current.group) {
    hostId = current.hostId
  } else {
    const joined = readGroupAnswer(
      await connect(host, "/sync/group/join", {
        method: "POST",
        body: { group: server.group, syncServer: server.url, address },
      }),
    )
    if (joined.group && joined.group !== server.group) throw anotherGroupError()
    hostId = joined.hostId
    group = joined.group ?? server.group
  }
  const sameServer = normalizeHostAddress(server.url) === address
  if (!sameServer) return { hostId, server }
  const updated: SyncServerRecord = { url: address, key: host.apiKey, group: group ?? server.group }
  writeSyncServer(updated)
  return { hostId, server: updated }
}

/** The name a host's bot gets when it sends no display name: a missing runtime is Hermes. */
export function defaultBotName(runtime?: "claude" | "codex"): string {
  if (runtime === "claude") return "Claude"
  if (runtime === "codex") return "Codex"
  return "Hermes"
}

function botRow(address: string, key: string, info: HostInfo, hostId: string | undefined): Profile {
  const at = Date.now()
  return {
    id: hostBotId(address),
    name: info.displayName || defaultBotName(info.runtime),
    baseUrl: `${address}/v1`,
    apiKey: key,
    model: "hermes-agent",
    botId: "bubble",
    ...(hostId ? { hostId } : {}),
    ...(info.runtime ? { runtime: info.runtime } : {}),
    hermesProfile: info.profile,
    createdAt: at,
    updatedAt: at,
  }
}

/**
 * Links one host by its address and key. The first host becomes this device's sync server; later
 * hosts join its group. A host in another group is refused before any bot row is saved.
 */
export async function linkHost(
  input: { url: string; key: string },
  { connect, saveBot, app, linked }: HostLinkOptions,
): Promise<LinkedHost> {
  const address = await reachedAddress(input.url, { app, linked })
  if (!address) throw invalidAddressError()
  const key = input.key.trim()
  if (!key) throw new HostLinkError("Enter the API key.", { code: "invalid_key" })
  const host: HostLinkHost = { baseUrl: `${address}/v1`, apiKey: key }
  const info = await checkHost(connect, host)
  const held = readSyncServer()
  const { hostId, server } = held
    ? await joinSyncServer(connect, host, held, address)
    : await linkSyncServer(connect, host, address, key)
  const bot = botRow(address, key, info, hostId)
  await saveBot(bot)
  return { bot, server }
}
