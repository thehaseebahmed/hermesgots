/**
 * The bot registry: Gots plugins register their Hermes profiles here, and the app reads them back.
 * A signed-in account mints a scoped host credential for each bot profile, which authorises only
 * the relay push and Community routes. Bot records arrive sealed to the account's inbox key
 * (`vault.ts`), so this only sees ids, flags and times; chats never pass through here.
 */

import {
  LEGACY_CATEGORIES,
  PUSH_CATEGORIES,
  PUSH_KINDS,
  actionsOf,
  chatId,
  charmId,
  charmReasonOf,
  momentOf,
  botId,
  categoryOf,
  httpLink,
  type FcmSender,
  type PushCategory,
  type PushDetail,
  type PushKind,
} from "./fcm.ts"

export interface RegistryStore {
  getWithMetadata(
    key: string,
    options: { type: "json" },
  ): Promise<{ data: unknown; etag?: string } | null>
  setJSON(
    key: string,
    data: unknown,
    options?: { onlyIfMatch: string } | { onlyIfNew: boolean },
  ): Promise<{ modified: boolean; etag?: string }>
  delete(key: string): Promise<void>
  list(options: { prefix: string }): Promise<{ blobs: { key: string }[] }>
}

export interface Inbox {
  keyId: string
  publicKey: string
}

export type Caller =
  | { kind: "user"; userId: string; provider?: string; pictureUrl?: string }
  | { kind: "device"; userId: string; deviceId: string; provider?: string; pictureUrl?: string }
  | { kind: "host"; token: string }
  | null

interface Host {
  tokenHash: string
  createdAt: number
  /** When this host last had a push sent for it, which is the gap a push is throttled by. */
  pushedAt?: number
  /** Identity provider (server-managed) and display-only profile picture captured when a user minted or rotated this host; pictureUrl is user-editable metadata and never proves identity. */
  provider?: string
  pictureUrl?: string
}

interface TokenEntry {
  userId: string
  hostId: string
}

/** One device signed in to an account, on the Netlify side; its token authorises account features. */
interface SignedInDevice {
  tokenHash: string
  provider?: string
  pictureUrl?: string
  hostId?: string
  createdAt: number
  updatedAt: number
}

interface DeviceTokenEntry {
  userId: string
  deviceId: string
}

/** A device caller resolved from a signed-in device token. */
export interface DeviceAuth {
  userId: string
  deviceId: string
  provider?: string
  pictureUrl?: string
}

export interface BotRecord {
  hostId: string
  keyId: string
  sealed: { v: 1; epk: string; iv: string; ct: string }
  enabled: boolean
  /** The manually added bot this one took over, so its chats stay with it on every device. */
  adopts?: string
  createdAt: number
  updatedAt: number
}

/** An Android install that wants pushes, as its app registered it. */
interface Device {
  token: string
  /** The categories of push it wants; absent for an app from before there were more than three. */
  categories?: string[]
  updatedAt: number
  /** When this device last asked for a test push, which is the gap its own tests are throttled by. */
  testedAt?: number
}

/** A code works for 30 minutes and up to 20 profiles, so one covers a sitting. */
/** Wrong secrets for a known code id before the code is burned. */
const MAX_BYTES = 16 * 1024
const MAX_DEVICES = 10
/** A host may ask for one push a second; the plugin throttles harder, this bounds a misbehaving one. */
const PUSH_GAP_MS = 1000
/** A person tapping a test button. */
const TEST_GAP_MS = 3000
const DEVICE_TOKEN = /^\S{20,4096}$/

const ID = /^[A-Za-z0-9_-]{1,64}$/

/** The categories a device asked for, as a list of the ones this site sends; null if it isn't a list. */
function cleanCategories(value: unknown): PushCategory[] | null {
  if (!Array.isArray(value)) return null
  return PUSH_CATEGORIES.filter((category) => value.includes(category))
}

/** The id a push or a clear is about, as the plugin writes it, or null where it names none. */
function cleanSession(value: unknown): string | null {
  return typeof value === "string" && value && value.length <= 200 ? value : null
}

async function fanOutDevices(
  store: RegistryStore,
  userId: string,
  send: (token: string) => Promise<"ok" | "gone" | "error">,
  skip: Set<string> = new Set(),
) {
  let sent = 0
  let failed = 0
  let skipped = 0
  for (const { key } of (await store.list({ prefix: `users/${userId}/devices/` })).blobs) {
    const deviceId = key.slice(key.lastIndexOf("/") + 1)
    if (skip.has(deviceId)) {
      skipped++
      continue
    }
    const device = await read<Device>(store, key)
    if (!device) continue
    const result = await send(device.data.token)
    if (result === "ok") sent++
    else {
      failed++
      if (result === "gone") await store.delete(key)
    }
  }
  return { sent, failed, skipped }
}

/**
 * A clear fanned out to the account's devices: every one but those `skip` names is told to drop the
 * entries about this id (`clearMessage` in `fcm.ts`). A device's own switches say nothing here — a
 * clear removes entries, it notifies nothing — and a token Firebase no longer knows is dropped the
 * same way a refused push drops it. Answers what each device did, so a caller can say so.
 */
async function clearDevices(
  store: RegistryStore,
  userId: string,
  fcm: FcmSender,
  sessionId: string,
  skip: Set<string>,
) {
  return fanOutDevices(store, userId, (token) => fcm.clear(token, sessionId), skip)
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } })
}

function error(message: string, status: number) {
  return json({ error: message }, status)
}

export async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

async function body(req: Request): Promise<Record<string, unknown> | null> {
  const raw = await req.text()
  if (raw.length > MAX_BYTES) return null
  try {
    const value = JSON.parse(raw)
    return value && typeof value === "object" && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

async function read<T>(store: RegistryStore, key: string) {
  const entry = await store.getWithMetadata(key, { type: "json" })
  return entry ? { data: entry.data as T, etag: entry.etag } : null
}

/** A host caller resolved from its token: a new credential, a retired legacy token, or neither. */
export type HostAuth =
  | { kind: "credential"; userId: string; hostId: string; provider?: string; pictureUrl?: string }
  | { kind: "retired" }
  | { kind: "unknown" }

/** Resolves a host bearer token against the new credential records, with legacy tokens refused. */
export async function resolveHost(store: RegistryStore, token: string): Promise<HostAuth> {
  const hash = await sha256(token)
  const entry = await read<TokenEntry>(store, `host_credentials/${hash}`)
  if (entry) {
    // A concurrent rotation can leave an older credential entry behind; the host record is the
    // authority on which token is current, so an orphan entry never resolves.
    const host = await read<Host>(store, `users/${entry.data.userId}/hosts/${entry.data.hostId}`)
    if (host?.data.tokenHash === hash)
      return {
        kind: "credential",
        userId: entry.data.userId,
        hostId: entry.data.hostId,
        ...(host.data.provider ? { provider: host.data.provider } : {}),
        ...(host.data.pictureUrl ? { pictureUrl: host.data.pictureUrl } : {}),
      }
    return { kind: "unknown" }
  }
  const legacy = await read<TokenEntry>(store, `tokens/${hash}`)
  return legacy ? { kind: "retired" } : { kind: "unknown" }
}

/** A fresh opaque host credential token. */
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return `mh_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`
}

/** A fresh opaque signed-in device token. */
function randomDeviceToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return `md_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`
}

/** A provider a device may carry into the Community routes; anything else names none. */
function cleanProvider(value: unknown): string | undefined {
  return value === "github" || value === "google" ? value : undefined
}

/** A display-only http(s) picture URL a device may carry; user-editable and never used to prove identity. */
function cleanPicture(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= 512 && /^https?:\/\//.test(value)
    ? value
    : undefined
}

/**
 * Resolves a signed-in device's bearer token to its account and device. A token whose device
 * record is gone or whose hash has rotated is no session.
 */
export async function resolveDeviceSession(
  store: RegistryStore,
  token: string,
): Promise<DeviceAuth | null> {
  if (!/^md_\S+$/.test(token)) return null
  const hash = await sha256(token)
  const entry = await read<DeviceTokenEntry>(store, `device_sessions/${hash}`)
  if (!entry) return null
  const record = await read<SignedInDevice>(
    store,
    `users/${entry.data.userId}/signed_in_devices/${entry.data.deviceId}`,
  )
  if (!record || record.data.tokenHash !== hash) return null
  return {
    userId: entry.data.userId,
    deviceId: entry.data.deviceId,
    ...(record.data.provider ? { provider: record.data.provider } : {}),
    ...(record.data.pictureUrl ? { pictureUrl: record.data.pictureUrl } : {}),
  }
}

/**
 * Registers or refreshes one signed-in device, issuing a fresh device token and rotating whatever
 * token it held before. A navigation through a new sign-in is one device, not another count.
 */
async function enrollSignedInDevice(
  store: RegistryStore,
  userId: string,
  deviceId: string,
  meta: { provider?: string; pictureUrl?: string; hostId?: string },
  now: number,
): Promise<{ token: string; deviceId: string; accountId: string; devices: number }> {
  const path = `users/${userId}/signed_in_devices/${deviceId}`
  const existing = await read<SignedInDevice>(store, path)
  if (existing) await store.delete(`device_sessions/${existing.data.tokenHash}`)
  const token = randomDeviceToken()
  const tokenHash = await sha256(token)
  await store.setJSON(`device_sessions/${tokenHash}`, {
    userId,
    deviceId,
  } satisfies DeviceTokenEntry)
  await store.setJSON(path, {
    tokenHash,
    ...(meta.provider ? { provider: meta.provider } : {}),
    ...(meta.pictureUrl ? { pictureUrl: meta.pictureUrl } : {}),
    ...(meta.hostId ? { hostId: meta.hostId } : {}),
    createdAt: existing?.data.createdAt ?? now,
    updatedAt: now,
  } satisfies SignedInDevice)
  const devices = (await store.list({ prefix: `users/${userId}/signed_in_devices/` })).blobs.length
  return { token, deviceId, accountId: userId, devices }
}

/**
 * Removes one device's signed-in session. When it was the account's last signed-in device, every
 * account host credential is revoked so the host is disconnected from Netlify.
 */
async function signOutSignedInDevice(
  store: RegistryStore,
  userId: string,
  deviceId: string,
): Promise<{ remaining: number; disconnected: boolean; revoked: number }> {
  const path = `users/${userId}/signed_in_devices/${deviceId}`
  const record = await read<SignedInDevice>(store, path)
  if (record) {
    await store.delete(`device_sessions/${record.data.tokenHash}`)
    await store.delete(path)
  }
  const remaining = (await store.list({ prefix: `users/${userId}/signed_in_devices/` })).blobs
    .length
  let revoked = 0
  if (remaining === 0) {
    for (const { key } of (await store.list({ prefix: `users/${userId}/hosts/` })).blobs) {
      await deleteHost(store, userId, key.slice(key.lastIndexOf("/") + 1))
      revoked++
    }
  }
  return { remaining, disconnected: remaining === 0, revoked }
}

/** What an `update` did: the record as it now stands, and whether this call wrote it. */
interface Update<T> {
  value: T | null
  wrote: boolean
}

/**
 * Read, change and write back on the etag read, retrying when someone wrote in between. It answers
 * the record as it now stands and whether this call wrote it, so a route that decided to leave the
 * record alone — a throttle whose gap hasn't passed — reads that from its own answer rather than
 * smuggling a flag out of the change.
 */
async function update<T>(
  store: RegistryStore,
  key: string,
  change: (current: T | null) => T | null,
): Promise<Update<T>> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await read<T>(store, key)
    const next = change(current?.data ?? null)
    if (next === null) return { value: current?.data ?? null, wrote: false }
    const result = await store.setJSON(
      key,
      next,
      current?.etag ? { onlyIfMatch: current.etag } : { onlyIfNew: true },
    )
    if (result.modified) return { value: next, wrote: true }
  }
  throw new Error("Changed too often")
}

async function deleteHost(store: RegistryStore, userId: string, hostId: string) {
  const host = await read<Host>(store, `users/${userId}/hosts/${hostId}`)
  if (host) {
    await store.delete(`host_credentials/${host.data.tokenHash}`)
    await store.delete(`tokens/${host.data.tokenHash}`)
  }
  for (const { key } of (await store.list({ prefix: `users/${userId}/bots/` })).blobs) {
    const bot = await read<BotRecord>(store, key)
    if (bot?.data.hostId !== hostId) continue
    await store.delete(key)
  }
  await store.delete(`users/${userId}/hosts/${hostId}`)
}

export interface RegistryContext {
  store: RegistryStore
  caller: Caller
  /** The account's inbox from its vault document, if sync is set up and the inbox published. */
  inbox: (userId: string) => Promise<Inbox | undefined>
  /** Origins the app runs on, which the plugin adds to Hermes's CORS list. */
  origins: string[]
  /** Sends to Android installs; null when no Firebase service account is configured. */
  fcm?: FcmSender | null
  now?: number
}

export async function handleRegistry(req: Request, ctx: RegistryContext) {
  const { store, caller } = ctx
  const now = ctx.now ?? Date.now()
  const url = new URL(req.url)
  const route = url.searchParams.get("route") ?? ""
  const id = url.searchParams.get("id") ?? ""
  const op = `${req.method} ${route}`

  if (caller?.kind === "host") {
    const auth = await resolveHost(store, caller.token)
    if (auth.kind === "retired") return error("Host links are retired", 410)
    if (auth.kind === "unknown") return error("This host isn't linked", 401)
    const { userId, hostId } = auth
    // A host credential is scoped to the relay: push, its dismissal, widget refresh and the
    // Community routes (the latter read in community.ts through resolveHost), plus enrolling a
    // linked device for host-wide sign-in. Every old host route — inbox, bot publishing, seen,
    // self-delete — stays closed.
    if (op === "POST host-device") {
      const input = await body(req)
      const deviceId = input?.deviceId
      if (typeof deviceId !== "string" || !ID.test(deviceId)) return error("Invalid device id", 400)
      const meta: { provider?: string; pictureUrl?: string; hostId?: string } = { hostId }
      // Legacy hosts minted before Host.provider was persisted leave provider unset until rotated
      // by a direct Identity session (`POST host`).
      const provider = cleanProvider(auth.provider)
      if (provider) meta.provider = provider
      const picture = cleanPicture(auth.pictureUrl)
      if (picture) meta.pictureUrl = picture
      return json(await enrollSignedInDevice(store, userId, deviceId, meta, now))
    }
    if (!["POST push", "POST push/dismiss", "POST push/widget-refresh"].includes(op)) {
      return error("Not found", 404)
    }

    if (op === "POST push") {
      const input = await body(req)
      const kind = input?.kind
      const sessionId = input?.session_id
      if (typeof kind !== "string" || !(PUSH_KINDS as readonly string[]).includes(kind)) {
        return error("Invalid kind", 400)
      }
      if (typeof sessionId !== "string" || !sessionId || sessionId.length > 200) {
        return error("Invalid session", 400)
      }
      // Older plugins say what a push is about but not which feature it belongs to.
      const category =
        input?.category === undefined ? categoryOf(kind as PushKind) : String(input.category)
      if (!(PUSH_CATEGORIES as readonly string[]).includes(category)) {
        return error("Invalid category", 400)
      }
      // Devices that have the app open already know.
      const skip = Array.isArray(input?.skip)
        ? new Set(input.skip.filter((d): d is string => typeof d === "string").slice(0, 50))
        : new Set<string>()
      if (!ctx.fcm) return error("Push isn't set up on this site", 503)
      const text = (value: unknown, max: number) =>
        typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined
      // What a phone draws, and only what it can: its words, whose picture it wears, and the two
      // links an approval carries. Everything here was written by the plugin, so all of it is
      // bounded and none of it is trusted — a picture or a button is an http(s) address or it is
      // nothing, and a notice with more than two buttons gives a tray the first two.
      // The body's bound is the plugin's own (`notice.APPROVAL_MAX` in `plugin/notice.py`, which a
      // plugin test holds this number to): the longest body it sends is an approval's command, and
      // a cut here would be a second cut of words a reader approves.
      const detail: PushDetail = {
        title: text(input?.title, 120),
        body: text(input?.body, 800),
        bot: botId(input?.bot),
        icon: httpLink(input?.icon),
        actions: actionsOf(input?.actions),
      }
      const chat = chatId(input?.chat)
      if (chat) detail.chat = chat
      // A reply's link is posted by the phone like a button's, so it is an http(s) address or
      // nothing.
      const reply = httpLink(input?.reply)
      if (reply) detail.reply = reply
      // Mark as read is the plugin's word, so it is a boolean or nothing, and the moment it covers
      // a whole number of milliseconds.
      if (input?.read === true) detail.read = true
      const at = momentOf(input?.at)
      if (at) detail.at = at
      // A bot's id on the charm is 16 lowercase hex characters or it names no bot there, and a
      // reason is one of the moments that needs an action or the charm has nothing to draw: both
      // were written by the plugin, so both are dropped rather than trusted, and neither costs the
      // notice a 400.
      const charm = charmId(input?.charm)
      if (charm) detail.charm = charm
      const charmReason = charmReasonOf(input?.charm_reason)
      if (charmReason) detail.charmReason = charmReason
      // The gap rides the host's own record, which this route already reads to learn whose push it
      // is: one read-modify-write on its etag, instead of a key of its own beside it. A record that
      // is there and unmodified is the gap refusing the push.
      const host = await update<Host>(store, `users/${userId}/hosts/${hostId}`, (current) => {
        if (!current) return null
        if (current.pushedAt !== undefined && now - current.pushedAt < PUSH_GAP_MS) return null
        return { ...current, pushedAt: now }
      })
      if (host.value && !host.wrote) return error("Slow down", 429)
      let sent = 0
      let failed = 0
      let skipped = 0
      let muted = 0
      for (const { key } of (await store.list({ prefix: `users/${userId}/devices/` })).blobs) {
        const deviceId = key.slice(key.lastIndexOf("/") + 1)
        if (skip.has(deviceId)) {
          skipped++
          continue
        }
        const device = await read<Device>(store, key)
        if (!device) continue
        if (!(device.data.categories ?? LEGACY_CATEGORIES).includes(category)) {
          muted++
          continue
        }
        const result = await ctx.fcm.send(
          device.data.token,
          kind as PushKind,
          category,
          sessionId,
          detail,
        )
        if (result === "ok") sent++
        else {
          failed++
          if (result === "gone") await store.delete(key)
        }
      }
      return json({ sent, failed, skipped, muted })
    }

    if (op === "POST push/dismiss") {
      const input = await body(req)
      const sessionId = cleanSession(input?.session_id)
      if (!sessionId) return error("Invalid session", 400)
      if (!ctx.fcm) return error("Push isn't set up on this site", 503)
      // Nothing is skipped: the host doesn't know which device pressed, and a clear that matches
      // nothing is a no-op. No gap either — a clear is idempotent, and two subjects dismissed in a
      // burst are two facts, not a flood.
      const { sent, failed } = await clearDevices(
        store,
        userId,
        ctx.fcm,
        sessionId,
        new Set<string>(),
      )
      return json({ sent, failed })
    }

    if (op === "POST push/widget-refresh") {
      const input = await body(req)
      const rawId = typeof input?.canvas_id === "string" ? input.canvas_id.trim() : ""
      if (!ID.test(rawId)) return error("Invalid canvas", 400)
      if (!ctx.fcm) return error("Push isn't set up on this site", 503)
      const host = await update<Host>(store, `users/${userId}/hosts/${hostId}`, (current) => {
        if (!current) return null
        if (current.pushedAt !== undefined && now - current.pushedAt < PUSH_GAP_MS) return null
        return { ...current, pushedAt: now }
      })
      if (host.value && !host.wrote) return error("Slow down", 429)
      const fcm = ctx.fcm
      const { sent, failed } = await fanOutDevices(store, userId, (token) =>
        fcm.widgetRefresh(token, rawId),
      )
      return json({ sent, failed })
    }

    return error("Not found", 404)
  }

  if (caller?.kind !== "user" && caller?.kind !== "device") return error("Sign in first", 401)
  const { userId } = caller

  if (op === "POST signed-in-device/signout") {
    const input = await body(req)
    if (!input) return error("Invalid JSON", 400)
    let deviceId: string
    if (caller.kind === "device") {
      if (input.deviceId !== undefined && input.deviceId !== caller.deviceId)
        return error("Invalid device id", 400)
      deviceId = caller.deviceId
    } else {
      deviceId = typeof input.deviceId === "string" ? input.deviceId : ""
      if (!ID.test(deviceId)) return error("Invalid device id", 400)
    }
    const pushDevice =
      typeof input.pushDevice === "string" && ID.test(input.pushDevice) ? input.pushDevice : ""
    if (pushDevice) await store.delete(`users/${userId}/devices/${pushDevice}`)
    return json(await signOutSignedInDevice(store, userId, deviceId))
  }

  if (op === "POST signed-in-devices") {
    if (caller.kind !== "user") return error("Not found", 404)
    const input = await body(req)
    const deviceId = input?.deviceId
    if (typeof deviceId !== "string" || !ID.test(deviceId)) return error("Invalid device id", 400)
    const meta: { provider?: string; pictureUrl?: string } = {}
    const provider = cleanProvider(caller.provider)
    if (provider) meta.provider = provider
    const picture = cleanPicture(caller.pictureUrl)
    if (picture) meta.pictureUrl = picture
    return json(await enrollSignedInDevice(store, userId, deviceId, meta, now))
  }

  if (
    caller.kind === "device" &&
    !["POST devices", "PATCH devices", "DELETE devices", "POST dismiss", "POST push-test"].includes(
      op,
    )
  ) {
    return error("Not found", 404)
  }

  if (op === "GET bots") {
    const bots: Record<string, BotRecord> = {}
    for (const { key } of (await store.list({ prefix: `users/${userId}/bots/` })).blobs) {
      const record = await read<BotRecord>(store, key)
      if (!record) continue
      bots[key.slice(key.lastIndexOf("/") + 1)] = record.data
    }
    return json({ bots })
  }

  if (op === "PATCH bots") {
    if (!ID.test(id)) return error("Invalid bot id", 400)
    const input = await body(req)
    if (!input) return error("Invalid JSON", 400)
    const { enabled, adopts } = input
    if (enabled !== undefined && typeof enabled !== "boolean") return error("Invalid enabled", 400)
    if (
      adopts !== undefined &&
      adopts !== null &&
      !(typeof adopts === "string" && ID.test(adopts))
    ) {
      return error("Invalid adopts", 400)
    }
    let missing = false
    const { value: record } = await update<BotRecord>(
      store,
      `users/${userId}/bots/${id}`,
      (current) => {
        if (!current) {
          missing = true
          return null
        }
        const { adopts: _previous, ...rest } = current
        const keep = adopts === undefined ? current.adopts : (adopts ?? undefined)
        return {
          ...rest,
          enabled: enabled ?? current.enabled,
          ...(keep ? { adopts: keep } : {}),
          updatedAt: now,
        }
      },
    )
    if (missing || !record) return error("Not found", 404)
    return json({ bot: record })
  }

  if (op === "POST devices") {
    const input = await body(req)
    const token = input?.token
    if (!ID.test(id)) return error("Invalid device id", 400)
    if (typeof token !== "string" || !DEVICE_TOKEN.test(token)) return error("Invalid token", 400)
    const prefix = `users/${userId}/devices/`
    const known = (await store.list({ prefix })).blobs.map((b) => b.key)
    if (!known.includes(`${prefix}${id}`) && known.length >= MAX_DEVICES) {
      return error("Too many devices", 409)
    }
    const categories = cleanCategories(input?.categories)
    if (input?.categories !== undefined && !categories) return error("Invalid categories", 400)
    // A token that rotates keeps what the device asked for, and the gap its own tests sit behind.
    const previous = await read<Device>(store, `${prefix}${id}`)
    const keep = categories ?? previous?.data.categories
    const testedAt = previous?.data.testedAt
    await store.setJSON(`${prefix}${id}`, {
      token,
      ...(keep ? { categories: keep } : {}),
      ...(testedAt !== undefined ? { testedAt } : {}),
      updatedAt: now,
    } satisfies Device)
    return json({ ok: true })
  }

  if (op === "PATCH devices") {
    const input = await body(req)
    if (!ID.test(id)) return error("Invalid device id", 400)
    const categories = cleanCategories(input?.categories)
    if (!categories) return error("Invalid categories", 400)
    const key = `users/${userId}/devices/${id}`
    const device = await read<Device>(store, key)
    if (!device) return error("This device isn't registered for push", 404)
    await store.setJSON(key, { ...device.data, categories, updatedAt: now } satisfies Device)
    return json({ ok: true })
  }

  if (op === "POST dismiss") {
    const input = await body(req)
    const sessionId = cleanSession(input?.session_id)
    if (!sessionId) return error("Invalid session", 400)
    // The device that dismissed it, which closed its own entry already and is not told again. An
    // app on the web has no device here at all — the registry holds Android installs — so it skips
    // nothing and every phone of the account is told.
    const device = typeof input?.device === "string" && ID.test(input.device) ? input.device : ""
    if (!ctx.fcm) return error("Push isn't set up on this site", 503)
    const { sent, failed, skipped } = await clearDevices(
      store,
      userId,
      ctx.fcm,
      sessionId,
      new Set(device ? [device] : []),
    )
    return json({ sent, failed, skipped })
  }

  if (op === "POST push-test") {
    if (!ID.test(id)) return error("Invalid device id", 400)
    if (!ctx.fcm) return error("Push isn't set up on this site", 503)
    // The gap rides this device's own record, so one device's test never throttles another's.
    const device = await update<Device>(store, `users/${userId}/devices/${id}`, (current) => {
      if (!current) return null
      if (current.testedAt !== undefined && now - current.testedAt < TEST_GAP_MS) return null
      return { ...current, testedAt: now }
    })
    if (device.value && !device.wrote) return error("Slow down", 429)
    if (!device.value) return error("This device isn't registered for push", 404)
    const reason = await ctx.fcm.test(device.value.token)
    return reason ? error(reason, 502) : json({ ok: true })
  }

  if (op === "DELETE devices") {
    if (!ID.test(id)) return error("Invalid device id", 400)
    await store.delete(`users/${userId}/devices/${id}`)
    return new Response(null, { status: 204 })
  }

  if (op === "POST host") {
    const input = await body(req)
    if (!input) return error("Invalid JSON", 400)
    const asked = input.hostId
    let hostId: string
    let existing: Host | null = null
    if (asked !== undefined) {
      if (typeof asked !== "string" || !/^[0-9a-f-]{36}$/.test(asked)) {
        return error("Invalid host id", 400)
      }
      const found = await read<Host>(store, `users/${userId}/hosts/${asked}`)
      if (!found) return error("Not found", 404)
      existing = found.data
      hostId = asked
      await store.delete(`host_credentials/${existing.tokenHash}`)
      await store.delete(`tokens/${existing.tokenHash}`)
    } else {
      hostId = crypto.randomUUID()
    }
    const token = randomToken()
    const tokenHash = await sha256(token)
    const provider = cleanProvider(caller.provider) ?? existing?.provider
    const picture = cleanPicture(caller.pictureUrl) ?? existing?.pictureUrl
    await store.setJSON(`host_credentials/${tokenHash}`, { userId, hostId } satisfies TokenEntry)
    await store.setJSON(`users/${userId}/hosts/${hostId}`, {
      ...(existing ?? {}),
      ...(provider ? { provider } : {}),
      ...(picture ? { pictureUrl: picture } : {}),
      tokenHash,
      createdAt: existing?.createdAt ?? now,
    } satisfies Host)
    return json({ hostId, token })
  }

  if (op === "POST hosts/revoke") {
    let revoked = 0
    for (const { key } of (await store.list({ prefix: `users/${userId}/hosts/` })).blobs) {
      await deleteHost(store, userId, key.slice(key.lastIndexOf("/") + 1))
      revoked++
    }
    return json({ revoked })
  }

  if (op === "DELETE hosts") {
    if (!/^[0-9a-f-]{36}$/.test(id)) return error("Invalid host id", 400)
    await deleteHost(store, userId, id)
    return new Response(null, { status: 204 })
  }

  return error("Not found", 404)
}
