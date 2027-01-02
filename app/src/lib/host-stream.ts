/**
 * One change stream for every bot on a host origin (ADR 0369).
 *
 * The app groups the bots it watches by host origin, picks the host's default-profile bot row and
 * opens `GET /api/plugins/gots/host/events` once with that row's key while the page is visible and
 * online. Each frame names its Hermes profile slug and is routed to the bot on that origin. The
 * opaque host cursor token is kept and sent back on reconnect. The stream closes while the page is
 * hidden or the device offline, and existing polls stay as the fallback.
 */
import { liveQuery } from "dexie"
import { useEffect, useEffectEvent, useSyncExternalStore } from "react"

import { db, type Profile } from "@/lib/db"
import { getSettings } from "@/lib/device-settings"
import { MISSING_ROUTE_MS } from "@/lib/freshness"
import { hostOriginUrl, isDefaultProfile, profileSlugOf, defaultProfileOf } from "@/lib/host-url"
import { pluginInfo } from "@/lib/plugin-info-core"
import { pluginRequest } from "@/lib/plugin-request"
import { deviceIsOnline, noteDevice, subscribeReach } from "@/lib/reach"

/** The feature `/info` advertises on the host's default profile when it serves the host stream. */
export const HOST_EVENTS_FEATURE = "host_events"

/** The feature `/info` advertises on the host's default profile when it serves host batch reads. */
export const HOST_BATCH_FEATURE = "host_batch"

/** A `runs` frame often arrives before the host sets the status the frame follows. */
export const RUNS_SETTLE_MS = 300

/** How long the stream may be silent before the client treats it as dead and reconnects. */
export const EVENTS_IDLE_MS = 50_000

/** Stream timings in one place, so a test can shorten the idle wait without waiting a minute. */
export const HOST_STREAM_TIMINGS = { idleMs: EVENTS_IDLE_MS }

/** Backoff between reconnects while the host is still wanted and the device is online. */
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const

/** The host's own proof of a missing stream route is rechecked after this while. */
const FEATURE_RECHECK_MS = MISSING_ROUTE_MS

/** The one table naming every host connection state and reason. */
export const HOST_CONNECTION_LABELS = {
  open: { state: "stream", stateLabel: "Stream", reasonLabel: "Stream open" },
  connecting: { state: "polling", stateLabel: "Polling", reasonLabel: "Stream connecting" },
  "no-host-stream": {
    state: "polling",
    stateLabel: "Polling",
    reasonLabel: "Plugin has no host stream",
  },
  "no-default-bot": {
    state: "polling",
    stateLabel: "Polling",
    reasonLabel: "Host has no default-profile bot",
  },
  offline: { state: "polling", stateLabel: "Polling", reasonLabel: "Device is offline" },
  hidden: { state: "polling", stateLabel: "Polling", reasonLabel: "App is in the background" },
} as const

export type HostConnectionReason = keyof typeof HOST_CONNECTION_LABELS

export interface HostStreamState {
  state: "stream" | "polling"
  stateLabel: "Stream" | "Polling"
  reason: HostConnectionReason
  reasonLabel: string
}

/** Shared empty watch lists and change kinds, so hooks pass the same stable values. */
export const NO_PROFILES: Profile[] = []
export const NO_KINDS: readonly string[] = []
export const SETTINGS_KINDS = ["settings"] as const
export const ROUTINE_KINDS = ["cron", "runs"] as const

/** One bot's identity as the host stream watches it. */
export const botWatchKey = (bot: Profile) =>
  `${bot.id}\n${bot.baseUrl}\n${bot.apiKey}\n${profileSlugOf(bot)}`

/** Every bot's identity, sorted, for an effect that watches the same set. */
export const botsWatchKey = (bots: Profile[], withCreated = false) =>
  bots
    .map((bot) => (withCreated ? `${botWatchKey(bot)}\n${bot.createdAt}` : botWatchKey(bot)))
    .sort()
    .join("\n\n")

/** Whether every host origin named is Stream open now. */
export function hostsStreaming(hosts: readonly string[]): boolean {
  const wanted = [...new Set(hosts.filter(Boolean))]
  return wanted.length > 0 && wanted.every((host) => hostWorkState(host).stream)
}

/** A change frame, routed to the bot its profile slug names on its host origin. */
export interface HostFrame {
  kind: string
  profile?: string
  botId?: string
  cursor?: number
  sessionId?: string
  since?: string
}

const connections = new Map<HostConnectionReason, HostStreamState>()

/** The connection state and reason for one label table entry. */
export function connectionOf(reason: HostConnectionReason): HostStreamState {
  const held = connections.get(reason)
  if (held) return held
  const next: HostStreamState = { reason, ...HOST_CONNECTION_LABELS[reason] }
  connections.set(reason, next)
  return next
}

interface WatchedBot {
  count: number
  profile: Profile
}

interface HostWatch {
  host: string
  bots: Map<string, WatchedBot>
  /** Every bot row this device knows on the host, disabled ones included. */
  known: Map<string, Profile>
  /** Default bot and profile-slug index, rebuilt whenever `known` changes. */
  index?: {
    defaultBot?: Profile
    bySlug: Map<string, Profile>
  }
  loaded: boolean
  knownLoaded: boolean
  stopKnown?: () => void
  connection: HostStreamState
  feature: "unknown" | "yes" | "no"
  batch: "unknown" | "yes" | "no"
  featureBot?: string
  checking: boolean
  controller?: AbortController
  retryTimer?: ReturnType<typeof setTimeout>
  featureTimer?: ReturnType<typeof setTimeout>
  recheckTimer?: ReturnType<typeof setTimeout>
  failures: number
  open: boolean
  runTimers: Map<string, ReturnType<typeof setTimeout>>
  pendingRuns: Map<string, HostFrame>
}

const watches = new Map<string, HostWatch>()
/** Each host's opaque `since` token, kept across hidden/offline closes and reconnects. */
const cursors = new Map<string, string>()
const listeners = new Set<() => void>()
const frameListeners = new Map<string, Set<(frame: HostFrame) => void>>()

function notify() {
  for (const listener of [...listeners]) listener()
}

function setConnection(watch: HostWatch, reason: HostConnectionReason) {
  const next = connectionOf(reason)
  if (watch.connection === next) return
  watch.connection = next
  notify()
}

function subscribeHostStream(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export { subscribeHostStream }

/** The connection state and reason for a host origin, for a screen to draw. */
export function hostConnection(host: string): HostStreamState {
  const watch = watches.get(host)
  if (watch) return watch.connection
  if (typeof document !== "undefined" && document.visibilityState === "hidden")
    return connectionOf("hidden")
  if (!deviceIsOnline()) return connectionOf("offline")
  return connectionOf("connecting")
}

/**
 * What a host's runs and jobs reads need to choose their path: whether the stream is open, whether
 * the host advertises the host batch reads, and the default-profile bot row whose key speaks for it.
 */
export interface HostWorkState {
  /** Whether the host's stream and batch support are resolved enough to choose a read. */
  ready: boolean
  /** Whether the one host stream is open. */
  stream: boolean
  /** Whether the host advertises the host batch reads. */
  batch: boolean
  /** The host's default-profile bot row, the one whose key speaks for the host. */
  defaultBot?: Profile
}

export function hostWorkState(host: string): HostWorkState {
  const watch = watches.get(host)
  if (!watch) return { ready: true, stream: false, batch: false }
  const defaultBot = defaultBotOf(watch)
  const withBot = defaultBot ? { defaultBot } : {}
  const work = (ready: boolean, stream: boolean, batch: boolean): HostWorkState => ({
    ready,
    stream,
    batch,
    ...withBot,
  })
  const reason = watch.connection.reason
  if (reason === "hidden" || reason === "offline" || reason === "no-default-bot")
    return work(true, false, false)
  if (!watch.knownLoaded) return work(false, false, false)
  if (watch.feature === "unknown" || watch.batch === "unknown") return work(false, false, false)
  return work(true, watch.connection.state === "stream" && watch.open, watch.batch === "yes")
}

/** The connection state and reason for a host origin, read in React. */
export function useHostConnection(host: string): HostStreamState {
  return useSyncExternalStore(subscribeHostStream, () => hostConnection(host))
}

/**
 * Hears each change frame routed to one bot on its host origin. A `runs` frame is delivered 300 ms
 * after it lands so the status it follows has arrived.
 */
export function onHostFrame(botId: string, listener: (frame: HostFrame) => void): () => void {
  const held = frameListeners.get(botId) ?? new Set()
  frameListeners.set(botId, held)
  held.add(listener)
  return () => {
    held.delete(listener)
    if (!held.size && frameListeners.get(botId) === held) frameListeners.delete(botId)
  }
}

const botHasServer = (bot: Profile) =>
  Boolean(bot.baseUrl.trim() && typeof bot.apiKey === "string" && bot.apiKey.trim())

function forgetIndex(watch: HostWatch) {
  watch.index = undefined
}

function indexOf(watch: HostWatch) {
  if (watch.index) return watch.index
  const bySlug = new Map<string, Profile>()
  const defaults: Profile[] = []
  for (const profile of watch.known.values()) {
    const slug = profileSlugOf(profile).toLowerCase()
    if (!bySlug.has(slug)) bySlug.set(slug, profile)
    if (botHasServer(profile) && isDefaultProfile(profile)) defaults.push(profile)
  }
  watch.index = { defaultBot: defaultProfileOf(defaults), bySlug }
  return watch.index
}

function defaultBotOf(watch: HostWatch): Profile | undefined {
  return indexOf(watch).defaultBot
}

function profileBotOf(watch: HostWatch, slug: string): Profile | undefined {
  const name = slug.trim().toLowerCase()
  if (!name) return undefined
  return indexOf(watch).bySlug.get(name)
}

function botKey(bot: Profile) {
  return botWatchKey(bot)
}

function deliver(botId: string, frame: HostFrame) {
  for (const listener of [...(frameListeners.get(botId) ?? [])]) listener(frame)
}

function settleRuns(watch: HostWatch, botId: string, frame: HostFrame) {
  const previous = watch.runTimers.get(botId)
  if (previous !== undefined) clearTimeout(previous)
  watch.pendingRuns.set(botId, frame)
  const timer = setTimeout(() => {
    watch.runTimers.delete(botId)
    const pending = watch.pendingRuns.get(botId)
    watch.pendingRuns.delete(botId)
    if (pending) deliver(botId, pending)
  }, RUNS_SETTLE_MS)
  watch.runTimers.set(botId, timer)
}

function route(watch: HostWatch, botId: string, frame: HostFrame) {
  if (frame.kind === "runs") settleRuns(watch, botId, frame)
  else deliver(botId, frame)
}

/** A reset catches every reader up, so it wakes a listener whatever kinds it asked for. */
export function frameWakes(frame: HostFrame, kinds: readonly string[]): boolean {
  return frame.kind === "reset" || kinds.includes(frame.kind)
}

function applyFrame(watch: HostWatch, kind: string, data: Record<string, unknown>) {
  const since = typeof data.since === "string" && data.since ? data.since : undefined
  if (since) cursors.set(watch.host, since)
  if (kind === "hello") {
    watch.open = true
    watch.failures = 0
    setConnection(watch, "open")
    const frame: HostFrame = { kind, ...(since ? { since } : {}) }
    for (const botId of watch.bots.keys()) route(watch, botId, frame)
    return
  }
  const profile = typeof data.profile === "string" ? data.profile : undefined
  const base: HostFrame = {
    kind,
    ...(profile ? { profile } : {}),
    ...(typeof data.cursor === "number" ? { cursor: data.cursor } : {}),
    ...(typeof data.session_id === "string" ? { sessionId: data.session_id } : {}),
    ...(since ? { since } : {}),
  }
  if (!profile) {
    for (const botId of watch.bots.keys()) route(watch, botId, base)
    return
  }
  // A frame's profile slug finds the bot on this origin, never another host's bot.
  const bot = profileBotOf(watch, profile)
  if (!bot) return
  route(watch, bot.id, { ...base, botId: bot.id })
}

function drainFrames(
  buffer: string,
  emit: (kind: string, data: Record<string, unknown>) => void,
): string {
  let rest = buffer.replace(/\r\n/g, "\n")
  for (;;) {
    const cut = rest.indexOf("\n\n")
    if (cut < 0) break
    const block = rest.slice(0, cut)
    rest = rest.slice(cut + 2)
    let kind = ""
    let data = ""
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue
      if (line.startsWith("event:")) kind = line.slice(6).trim()
      else if (line.startsWith("data:")) data += (data ? "\n" : "") + line.slice(5).trimStart()
    }
    if (!kind) continue
    let payload: Record<string, unknown> = {}
    if (data) {
      try {
        const parsed: unknown = JSON.parse(data)
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
          payload = parsed as Record<string, unknown>
        else continue
      } catch {
        continue
      }
    }
    emit(kind, payload)
  }
  return rest
}

function clearRetry(watch: HostWatch) {
  if (watch.retryTimer !== undefined) {
    clearTimeout(watch.retryTimer)
    watch.retryTimer = undefined
  }
  if (watch.featureTimer !== undefined) {
    clearTimeout(watch.featureTimer)
    watch.featureTimer = undefined
  }
}

function clearRecheck(watch: HostWatch) {
  if (watch.recheckTimer === undefined) return
  clearTimeout(watch.recheckTimer)
  watch.recheckTimer = undefined
}

function cancel(watch: HostWatch) {
  clearRetry(watch)
  const controller = watch.controller
  if (!controller) {
    watch.open = false
    clearRunTimers(watch)
    return
  }
  watch.controller = undefined
  watch.open = false
  controller.abort()
  clearRunTimers(watch)
}

function clearRunTimers(watch: HostWatch) {
  for (const timer of watch.runTimers.values()) clearTimeout(timer)
  watch.runTimers.clear()
  watch.pendingRuns.clear()
}

function scheduleRetry(watch: HostWatch) {
  if (watches.get(watch.host) !== watch) return
  if (watch.retryTimer !== undefined) return
  if (document.visibilityState === "hidden" || !deviceIsOnline()) return
  if (watch.feature !== "yes" || !defaultBotOf(watch)) return
  const wait = RETRY_MS[Math.min(watch.failures, RETRY_MS.length - 1)]
  watch.failures += 1
  setConnection(watch, "connecting")
  watch.retryTimer = setTimeout(() => {
    watch.retryTimer = undefined
    reconcile(watch)
  }, wait)
}

function scheduleFeatureCheck(watch: HostWatch, key: string) {
  if (watches.get(watch.host) !== watch) return
  if (watch.featureTimer !== undefined) return
  if (document.visibilityState === "hidden" || !deviceIsOnline()) return
  if (watch.feature !== "unknown" || watch.featureBot !== key) return
  const wait = RETRY_MS[Math.min(watch.failures, RETRY_MS.length - 1)]
  watch.failures += 1
  watch.featureTimer = setTimeout(() => {
    watch.featureTimer = undefined
    reconcile(watch)
  }, wait)
}

function scheduleFeatureRecheck(watch: HostWatch, key: string) {
  if (watches.get(watch.host) !== watch) return
  if (watch.recheckTimer !== undefined) return
  if (watch.feature !== "no" || watch.featureBot !== key) return
  watch.recheckTimer = setTimeout(() => {
    watch.recheckTimer = undefined
    if (watches.get(watch.host) !== watch || watch.featureBot !== key) return
    if (watch.feature !== "no") return
    watch.feature = "unknown"
    watch.batch = "unknown"
    watch.checking = false
    reconcile(watch)
  }, FEATURE_RECHECK_MS)
}

function readWithin(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  ms: number,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const quiet = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new DOMException("The host stopped sending.", "TimeoutError")),
      ms,
    )
  })
  return Promise.race([reader.read(), quiet]).finally(() => clearTimeout(timer))
}

async function readStream(watch: HostWatch, bot: Profile, controller: AbortController) {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let ended = false
  const onAbort = () => {
    void reader?.cancel().catch(() => undefined)
  }
  controller.signal.addEventListener("abort", onAbort, { once: true })
  try {
    const settings = await getSettings()
    const device = (settings.push ?? settings.fcm)?.device
    const since = cursors.get(watch.host)
    const params = new URLSearchParams()
    if (since) params.set("since", since)
    if (device) params.set("device", device)
    const query = params.toString() ? `?${params.toString()}` : ""
    const response = await pluginRequest(
      { baseUrl: bot.baseUrl, apiKey: bot.apiKey },
      `/host/events${query}`,
      { signal: controller.signal, stream: true, background: true },
    )
    if (!response.ok) throw new Error(`The host refused the stream (${response.status}).`)
    if (!response.body) throw new Error("The host sent no stream body.")
    reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    while (!controller.signal.aborted) {
      const { done, value } = await readWithin(reader, HOST_STREAM_TIMINGS.idleMs)
      if (done) {
        ended = true
        break
      }
      buffer += decoder.decode(value, { stream: true })
      buffer = drainFrames(buffer, (kind, data) => applyFrame(watch, kind, data))
    }
  } catch {
    // A stream that dropped or went quiet is reopened below while the host is still wanted.
  } finally {
    controller.signal.removeEventListener("abort", onAbort)
    if (reader && !ended && !controller.signal.aborted)
      void reader.cancel().catch(() => undefined)
    if (watch.controller === controller) {
      watch.controller = undefined
      watch.open = false
      if (!controller.signal.aborted && watch.feature === "yes") scheduleRetry(watch)
    }
  }
}

function startStream(watch: HostWatch, bot: Profile) {
  const controller = new AbortController()
  watch.controller = controller
  watch.open = false
  setConnection(watch, "connecting")
  void readStream(watch, bot, controller)
}

function ensureFeature(watch: HostWatch, bot: Profile, key: string) {
  if (watch.feature !== "unknown" || watch.checking) return
  watch.checking = true
  setConnection(watch, "connecting")
  void pluginInfo({ baseUrl: bot.baseUrl, apiKey: bot.apiKey })
    .then((info) => {
      if (watches.get(watch.host) !== watch || watch.featureBot !== key) return
      watch.checking = false
      if (!info) {
        // A transient miss says nothing about the plugin's features: stay unknown and ask again.
        scheduleFeatureCheck(watch, key)
        return
      }
      const features = info.features ?? []
      const previous = watch.connection
      watch.failures = 0
      watch.batch = features.includes(HOST_BATCH_FEATURE) ? "yes" : "no"
      watch.feature = features.includes(HOST_EVENTS_FEATURE) ? "yes" : "no"
      reconcile(watch)
      if (watch.feature === "no") scheduleFeatureRecheck(watch, key)
      if (watch.connection === previous) notify()
    })
    .catch(() => {
      if (watches.get(watch.host) !== watch || watch.featureBot !== key) return
      watch.checking = false
      scheduleFeatureCheck(watch, key)
    })
}

function reconcile(watch: HostWatch) {
  if (watches.get(watch.host) !== watch) return
  if (document.visibilityState === "hidden") {
    cancel(watch)
    setConnection(watch, "hidden")
    return
  }
  if (!deviceIsOnline()) {
    cancel(watch)
    setConnection(watch, "offline")
    return
  }
  const bot = defaultBotOf(watch)
  if (!bot) {
    cancel(watch)
    setConnection(watch, "no-default-bot")
    return
  }
  const key = botKey(bot)
  if (watch.featureBot !== key) {
    cancel(watch)
    watch.feature = "unknown"
    watch.featureBot = key
    watch.checking = false
  }
  if (watch.feature === "unknown") {
    ensureFeature(watch, bot, key)
    setConnection(watch, "connecting")
    return
  }
  if (watch.feature === "no") {
    cancel(watch)
    setConnection(watch, "no-host-stream")
    scheduleFeatureRecheck(watch, key)
    return
  }
  if (watch.controller || watch.retryTimer !== undefined) {
    if (!watch.open) setConnection(watch, "connecting")
    return
  }
  startStream(watch, bot)
}

function loadKnown(watch: HostWatch) {
  if (watch.loaded) return
  watch.loaded = true
  const apply = (rows: Profile[]) => {
    if (watches.get(watch.host) !== watch) return
    const onHost = rows.filter((row) => hostOriginUrl(row.baseUrl) === watch.host)
    const present = new Set(onHost.map((row) => row.id))
    for (const id of [...watch.known.keys()]) {
      if (watch.bots.has(id)) continue
      if (!present.has(id)) watch.known.delete(id)
    }
    for (const row of onHost) watch.known.set(row.id, row)
    forgetIndex(watch)
    watch.knownLoaded = true
    reconcile(watch)
    notify()
  }
  const stop = liveQuery(() => db.profiles.toArray()).subscribe(apply, () => {
    if (watches.get(watch.host) !== watch) return
    watch.knownLoaded = true
    reconcile(watch)
    notify()
  })
  watch.stopKnown = () => stop.unsubscribe()
  }

function reconcileAll() {
  for (const watch of [...watches.values()]) reconcile(watch)
}

let listening = false
let stopReach: (() => void) | undefined

const onOnline = () => noteDevice(true)
const onOffline = () => noteDevice(false)

function syncListening() {
  const wanted = watches.size > 0
  if (wanted === listening) return
  if (wanted) {
    listening = true
    document.addEventListener("visibilitychange", reconcileAll)
    window.addEventListener("online", onOnline)
    window.addEventListener("offline", onOffline)
    stopReach = subscribeReach(reconcileAll)
    return
  }
  listening = false
  document.removeEventListener("visibilitychange", reconcileAll)
  window.removeEventListener("online", onOnline)
  window.removeEventListener("offline", onOffline)
  stopReach?.()
  stopReach = undefined
}

/**
 * Watches the bots named, grouped by host origin. Each origin opens its one host stream while any
 * bot on it is watched, and the returned cleanup releases this watch.
 */
export function watchHostStream(bots: Profile[]): () => void {
  const entries: { host: string; id: string }[] = []
  for (const bot of bots) {
    if (!bot.baseUrl.trim()) continue
    const host = hostOriginUrl(bot.baseUrl)
    if (!host) continue
    let watch = watches.get(host)
    if (!watch) {
      watch = {
        host,
        bots: new Map(),
        known: new Map(),
        loaded: false,
        knownLoaded: false,
        connection: connectionOf("connecting"),
        feature: "unknown",
        batch: "unknown",
        checking: false,
        failures: 0,
        open: false,
        runTimers: new Map(),
        pendingRuns: new Map(),
      }
      watches.set(host, watch)
    }
    const held = watch.bots.get(bot.id)
    if (held) {
      held.count += 1
      held.profile = bot
    } else {
      watch.bots.set(bot.id, { count: 1, profile: bot })
    }
    watch.known.set(bot.id, bot)
    forgetIndex(watch)
    entries.push({ host, id: bot.id })
  }
  syncListening()
  for (const host of new Set(entries.map((entry) => entry.host))) {
    const watch = watches.get(host)
    if (!watch) continue
    loadKnown(watch)
    reconcile(watch)
  }
  let released = false
  return () => {
    if (released) return
    released = true
    for (const { host, id } of entries) {
      const watch = watches.get(host)
      if (!watch) continue
      const held = watch.bots.get(id)
      if (!held) continue
      held.count -= 1
      if (held.count > 0) continue
      watch.bots.delete(id)
      if (watch.bots.size === 0) {
        cancel(watch)
        clearRunTimers(watch)
        clearRecheck(watch)
        watch.stopKnown?.()
        watch.stopKnown = undefined
        watches.delete(host)
        notify()
      } else {
        reconcile(watch)
      }
    }
    syncListening()
  }
}

/**
 * Follows the host stream for the bots named: opens the host's stream through the one watch, hears
 * change frames of `kinds` for each bot and runs `wake` with that bot's id. Answers whether every
 * host the bots are on is `Stream`, so a read can keep its timer at `SAFETY_MS` while it is.
 */
export function useHostChanges(
  bots: Profile[],
  kinds: readonly string[],
  wake: (botId: string, frame: HostFrame) => void,
): boolean {
  useHostStream(bots)
  const kindKey = kinds.join("\n")
  const botsKey = botsWatchKey(bots)
  const heard = useEffectEvent(wake)
  const currentBots = useEffectEvent(() => bots)
  useEffect(() => {
    if (!botsKey) return
    const wanted = new Set(kindKey.split("\n").filter(Boolean))
    const stops = currentBots().map((bot) =>
      onHostFrame(bot.id, (frame) => {
        if (frameWakes(frame, [...wanted])) heard(bot.id, frame)
      }),
    )
    return () => {
      for (const stop of stops) stop()
    }
  }, [botsKey, kindKey])
  const hosts = [...new Set(bots.map((bot) => hostOriginUrl(bot.baseUrl)).filter(Boolean))].sort()
  const hostKey = hosts.join("\n")
  return useSyncExternalStore(subscribeHostStream, () =>
    hostKey ? hostsStreaming(hosts) : false,
  )
}

/** Watches the bots named through the app's host stream, keyed by their addresses and keys. */
export function useHostStream(bots: Profile[]) {
  const key = botsWatchKey(bots, true)
  const currentBots = useEffectEvent(() => bots)
  useEffect(() => {
    if (!key) return
    return watchHostStream(currentBots())
  }, [key])
}
