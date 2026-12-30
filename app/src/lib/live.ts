import { useSyncExternalStore } from "react"
import { liveQuery } from "dexie"

import { MISSING_ROUTE_MS } from "@/lib/freshness"
import { quietly } from "@/lib/report"
import { connectionKey, serverConfig } from "@/lib/connection"
import { cooldown } from "@/lib/cooldown"
import { db, getSettings, type Profile } from "@/lib/db"
import { followEvents, getPluginFeatures, HermesError, type HermesConfig } from "@/lib/hermes"
import { reconcileHistory } from "@/lib/history"
import { markResume } from "@/lib/resume-trace"
import { takeHostTitle } from "@/lib/title"
import { readReads } from "@/lib/read-host"
import { syncChatsOf } from "@/lib/sync"

/**
 * Hears from each server's Gots plugin as things change, instead of asking every so often: one
 * stream per server while the app is on screen. Events only say what changed; the app then fetches
 * it the way it always has, so a missed event costs no more than the timer it replaces. Nothing
 * depends on this: a bot whose stream isn't open (an older plugin, a proxy that buffers it, a page
 * in the background) keeps the timers it always had, and a live one keeps them as a slow safety net.
 */

/** Backoff between reconnects. */
const RETRY_MS = [1000, 2000, 5000, 10_000, 30_000]
/** A `runs` event often comes with a status the server sets a moment later. */
const RUNS_SETTLE_MS = 300

/** Every kind of change a screen can be woken by; `catchUpAll` asks each of them after a gap. */
export const KINDS = [
  "cron",
  "runs",
  "projects",
  "research",
  "meetings",
  "closes",
  "canvas",
  "canvas_docs",
  "room",
  "settings",
] as const
export type Kind = (typeof KINDS)[number]

/** Whether a frame's name is a kind this build knows; anything else is a newer plugin's news. */
const isKind = (name: string): name is Kind => (KINDS as readonly string[]).includes(name)
type Connection = Pick<HermesConfig, "baseUrl" | "apiKey"> & { disabled?: boolean }

export { connectionKey }

interface Stream {
  controller: AbortController
}

const streams = new Map<string, Stream>()
/** Where each stream got to, so a reconnect only hears what it missed. */
const cursors = new Map<string, number>()
/** Plugins without the stream. */
const unsupported = cooldown(MISSING_ROUTE_MS)
/** Connections whose stream is open. */
let live = new Set<string>()
/** Changes heard per connection and kind, for screens to refresh on. */
let ticks: Record<string, number> = {}
const listeners = new Set<() => void>()
const changeListeners = new Map<Kind, Set<(key: string, session?: string) => void>>()
/** Chats on screen, which catch up as soon as their session moves. */
const openChats = new Set<string>()
let profiles: Profile[] = []

function notify() {
  listeners.forEach((listener) => listener())
}

function setLive(key: string, on: boolean) {
  if (live.has(key) === on) return
  live = new Set(live)
  if (on) live.add(key)
  else live.delete(key)
  notify()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const tickKey = (key: string, kind: Kind) => `${kind}\n${key}`

/**
 * The one place a change is noted: a server's frame comes through here, and so does a component test
 * that stands in for a frame, so what a screen hears is the same news either way.
 */
export function noteChange(key: string, kind: Kind, session?: string) {
  const id = tickKey(key, kind)
  ticks = { ...ticks, [id]: (ticks[id] ?? 0) + 1 }
  notify()
  changeListeners.get(kind)?.forEach((listener) => listener(key, session))
}

/**
 * Holds a server's stream open for a component test, as `noteChange` stands in for its frames, and
 * puts it back however the test ends.
 */
export function holdLive(profile: Connection) {
  const key = connectionKey(profile)
  setLive(key, true)
  return () => setLive(key, false)
}

/**
 * Holds a server's stream as one being opened, for a component test: the status a bot carries while its
 * stream is on its way, or while a proxy buffers it and no frame ever lands.
 */
export function holdOpening(profile: Connection) {
  const key = connectionKey(profile)
  const controller = new AbortController()
  streams.set(key, { controller })
  notify()
  return () => {
    if (streams.get(key)?.controller === controller) streams.delete(key)
    notify()
  }
}

/** How a bot hears about changes: `push` is an open stream, `connecting` one not yet answering,
 * `unsupported` a plugin without it, `off` none wanted (hidden page, offline, disabled, no key). */
export type LiveStatus = "push" | "connecting" | "unsupported" | "off"

function statusOf(profile?: Connection | null): LiveStatus {
  if (!profile) return "off"
  // A bot no stream was opened for has no connection to report, whatever this device is hearing for
  // the host it shares a key with: it is turned off, or has no key and address to call with, and the
  // cooldown of a stream that failed for a sibling's key is not its own (`reconcileStreams` skips the
  // same three).
  if (profile.disabled || !profile.apiKey || !profile.baseUrl.trim()) return "off"
  const key = connectionKey(profile)
  if (live.has(key)) return "push"
  if (unsupported.cooling(key)) return "unsupported"
  return streams.has(key) ? "connecting" : "off"
}

export function useLiveStatus(profile?: Connection | null) {
  return useSyncExternalStore(subscribe, () => statusOf(profile))
}

/**
 * What each status is called on a screen, and the line saying what it means. A bot's own page reports
 * both under *Connection*: one table, so the word a reader meets there is the app's, not one screen's.
 * `off` is `Off` rather than `Polling`, because no stream is wanted at all — the bot is turned off, has
 * no key to call with, or this device is away — and nothing polls on its behalf.
 */
export const CONNECTION_LABELS: Record<LiveStatus, { label: string; detail: string }> = {
  push: { label: "Push", detail: "Stream open" },
  connecting: { label: "Polling", detail: "Stream connecting" },
  unsupported: { label: "Polling", detail: "Plugin has no stream" },
  off: { label: "Off", detail: "No stream open" },
}

/** Whether the bot's server is telling this device about changes right now. */
export function isLive(profile?: Connection | null) {
  return Boolean(profile && live.has(connectionKey(profile)))
}

/**
 * Whether the bot's server is expected to say when things change: its stream is open, or is being
 * opened — as it is for a moment each time the page comes back to the foreground. A read that is
 * only a net under the stream waits for the stream's answer rather than running in that moment.
 */
export function awaitsStream(profile?: Connection | null) {
  const status = statusOf(profile)
  return status === "push" || status === "connecting"
}

export function useLive(profile?: Connection | null) {
  return useSyncExternalStore(subscribe, () => isLive(profile))
}

/** Whether every one of these bots' servers is telling this device about changes right now. */
export function useAllLive(profiles?: Connection[] | null) {
  return useSyncExternalStore(subscribe, () =>
    Boolean(profiles?.length && profiles.every((profile) => isLive(profile))),
  )
}

/** Counts the changes of a kind heard from any server. */
export function useAnyChange(kind: Kind) {
  return useSyncExternalStore(subscribe, () =>
    Object.entries(ticks).reduce(
      (sum, [id, count]) => (id.startsWith(`${kind}\n`) ? sum + count : sum),
      0,
    ),
  )
}

/** Counts the changes of a kind heard for the bot's server; a screen refreshes when it moves. */
export function useChanges(kind: Kind, profile?: Connection | null) {
  return useSyncExternalStore(subscribe, () =>
    profile ? (ticks[tickKey(connectionKey(profile), kind)] ?? 0) : 0,
  )
}

/**
 * The same for code outside React; the listener gets the connection key that changed, and the session
 * the host named with it — none where this device missed what the server said, so anything may have.
 */
export function onChanges(kind: Kind, listener: (key: string, session?: string) => void) {
  const set = changeListeners.get(kind) ?? new Set()
  set.add(listener)
  changeListeners.set(kind, set)
  return () => {
    set.delete(listener)
  }
}

const sessionListeners = new Set<(key: string, session?: string) => void>()

/**
 * Hears that a session moved on a server, or (no session) that this device missed some of what a
 * server said and every session on it may have: the listener decides whether it is the one on show.
 */
export function onSessionMoved(listener: (key: string, session?: string) => void) {
  sessionListeners.add(listener)
  return () => {
    sessionListeners.delete(listener)
  }
}

/** Marks a chat as on screen until the returned function is called. */
export function watchChat(conversationId: string) {
  openChats.add(conversationId)
  return () => {
    openChats.delete(conversationId)
  }
}

/** Whether this device has the chat named open right now, where its own activity marks it. */
export function chatOnScreen(conversationId: string) {
  return openChats.has(conversationId)
}

const catchingUp = new Set<string>()
const catchUpAgain = new Set<string>()

/** Catches a chat up, once more after the catch-up already running if it's asked again meanwhile. */
function catchUpChat(conversationId: string) {
  if (catchingUp.has(conversationId)) {
    catchUpAgain.add(conversationId)
    return
  }
  catchingUp.add(conversationId)
  // Called when the server says the session moved, which a mode or a plan does without a row.
  reconcileHistory(conversationId, { changed: true })
    .catch(quietly("Catching up a chat"))
    .finally(() => {
      catchingUp.delete(conversationId)
      if (catchUpAgain.delete(conversationId)) catchUpChat(conversationId)
    })
}

function botsOf(key: string) {
  return profiles.filter((profile) => connectionKey(profile) === key)
}

async function chatsFor(key: string, sessionId: unknown) {
  if (typeof sessionId !== "string" || !sessionId) return []
  const bots = new Set(botsOf(key).map((bot) => bot.id))
  return (await db.conversations.where("hermesSessionId").equals(sessionId).toArray()).filter((c) =>
    bots.has(c.profileId),
  )
}

/** After a gap in what this device heard: everything that may have changed meanwhile. */
function catchUpAll(key: string) {
  // The chat lists are the part a return to the app must not wait for, and nothing in a resume
  // changed the account's documents: they're merged here, not the whole sync.
  void syncChatsOf(botsOf(key).map((bot) => bot.id))
  for (const id of openChats) {
    void db.conversations.get(id).then((chat) => {
      if (chat && botsOf(key).some((bot) => bot.id === chat.profileId)) catchUpChat(id)
    })
  }
  sessionListeners.forEach((listener) => listener(key))
  for (const kind of KINDS) noteChange(key, kind)
}

async function applyTitle(key: string, sessionId: unknown) {
  for (const chat of await chatsFor(key, sessionId)) {
    const bot = profiles.find((p) => p.id === chat.profileId)
    if (bot) await takeHostTitle(chat.id, bot, chat.hermesSessionId)
  }
}

const settling = new Map<string, number>()

function bumpRunsSoon(key: string) {
  window.clearTimeout(settling.get(key))
  settling.set(
    key,
    window.setTimeout(() => {
      settling.delete(key)
      noteChange(key, "runs")
    }, RUNS_SETTLE_MS),
  )
}

function onEvent(key: string, event: string, data: Record<string, unknown>) {
  const cursor = typeof data.cursor === "number" ? data.cursor : undefined
  const resumed = cursors.has(key)
  if (cursor !== undefined) cursors.set(key, cursor)
  switch (event) {
    case "hello":
      setLive(key, true)
      markResume("stream-hello")
      // A first stream only starts listening now; whatever happened before was missed.
      if (!resumed) catchUpAll(key)
      break
    case "reset":
      catchUpAll(key)
      break
    case "session":
      if (typeof data.session_id === "string")
        sessionListeners.forEach((listener) => listener(key, data.session_id as string))
      void chatsFor(key, data.session_id).then((chats) =>
        chats.filter((c) => openChats.has(c.id)).forEach((c) => catchUpChat(c.id)),
      )
      break
    case "title":
      void applyTitle(key, data.session_id).catch(quietly("Reading a title"))
      break
    case "chats":
      void syncChatsOf(botsOf(key).map((bot) => bot.id))
      break
    case "reads":
      // A read made on another device: the host holds it beside the item, and adopting it here is
      // what clears this device's dot — no pass, no Netlify request (ADR 0254).
      for (const bot of botsOf(key)) void readReads(bot)
      break
    case "runs":
      bumpRunsSoon(key)
      break
    default:
      // Every other kind is a screen's own: the frame names it and its listeners refresh. A kind
      // added to `KINDS` bumps here without being listed again; a newer plugin's news is ignored.
      if (isKind(event))
        noteChange(key, event, typeof data.session_id === "string" ? data.session_id : undefined)
      break
  }
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms)
    signal.addEventListener("abort", () => {
      window.clearTimeout(timer)
      resolve()
    })
  })
}

/** Whether a failed stream means the plugin doesn't serve it (rather than the server being away). */
async function lacksStream(config: HermesConfig, error: unknown) {
  // Hermes's 404 for an unknown route skips its CORS middleware, so it can arrive with no status.
  if (!(error instanceof HermesError) || (error.status && error.status !== 404)) return false
  try {
    return !(await getPluginFeatures(config)).includes("events")
  } catch {
    // The plugin is mandatory, so this is the server being away, not a plugin without the stream.
    return false
  }
}

async function follow(config: HermesConfig, key: string, signal: AbortSignal) {
  let failures = 0
  while (!signal.aborted) {
    try {
      const settings = await getSettings()
      const device = (settings.push ?? settings.fcm)?.device
      await followEvents(config, { since: cursors.get(key), device, signal }, (event, data) => {
        failures = 0
        onEvent(key, event, data)
      })
    } catch (error) {
      if (!signal.aborted && (await lacksStream(config, error))) {
        unsupported.start(key)
        notify()
        window.setTimeout(reconcileStreams, MISSING_ROUTE_MS)
        break
      }
    }
    setLive(key, false)
    await wait(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)], signal)
  }
  setLive(key, false)
  if (streams.get(key)?.controller.signal === signal) streams.delete(key)
  notify()
}

/** Opens a stream for each server that should have one, and closes the rest. */
function reconcileStreams() {
  const active = document.visibilityState === "visible" && navigator.onLine
  const wanted = new Map<string, Profile>()
  if (active) {
    for (const profile of profiles) {
      if (profile.disabled || !profile.apiKey || !profile.baseUrl.trim()) continue
      const key = connectionKey(profile)
      if (unsupported.cooling(key)) continue
      if (!wanted.has(key)) wanted.set(key, profile)
    }
  }
  for (const [key, stream] of streams) {
    if (wanted.has(key)) continue
    stream.controller.abort()
    streams.delete(key)
    setLive(key, false)
    notify()
  }
  for (const [key, profile] of wanted) {
    if (streams.has(key)) continue
    const controller = new AbortController()
    streams.set(key, { controller })
    notify()
    void follow(serverConfig(profile), key, controller.signal)
  }
}

/** Opens every stream again, say after this device starts to receive push, which the plugin skips
 * for a device whose stream says it's looking at the app. */
export function reconnectLive() {
  for (const [key, stream] of streams) {
    stream.controller.abort()
    streams.delete(key)
    setLive(key, false)
  }
  reconcileStreams()
}

let started = false

/** Keeps a stream open to each server while the app is on screen and online. */
export function startLive() {
  if (started) return
  started = true
  liveQuery(() => db.profiles.toArray()).subscribe((value) => {
    profiles = value
    reconcileStreams()
  })
  document.addEventListener("visibilitychange", reconcileStreams)
  window.addEventListener("online", reconcileStreams)
  window.addEventListener("offline", reconcileStreams)
}
