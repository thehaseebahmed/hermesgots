/**
 * The routine inbox: the answers a bot's routines left for the reader on its host, unread until
 * marked read. Each host is asked on its own, answers are kept on this device like other host reads,
 * and a read that could not reach the host is resent with the next read of that bot's inbox.
 */
import { useEffect, useRef, useState } from "react"

import { stage } from "@/chat-next/attach"
import { ChatDriver } from "@/chat-next/driver"
import { createChat } from "@/lib/chats"
import { dropChats, syncChats } from "@/lib/chat-sync"
import { onDeviceCleared, type Conversation, type Profile } from "@/lib/db"
import { READ_TIMEOUT_MS, ROUTINES_MS, SAFETY_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { forgetAnswer, keepAnswer, keptAnswer, readAnswer } from "@/lib/host-answers"
import { botsWatchKey, NO_PROFILES, useHostChanges } from "@/lib/host-stream"
import { hasFeature, pluginCall, type HostConnection } from "@/lib/plugin-info"
import { onReconnect } from "@/lib/reach"

/** The feature `/info` advertises when the host keeps a routine inbox. */
export const INBOX_FEATURE = "routine_inbox"

export interface InboxItem {
  id: string
  jobId: string
  run: string
  name: string
  text: string
  at: number
  readAt?: number
  chatId?: string
}

const INBOX_KINDS = ["inbox"] as const
const INBOX_KIND = "routine-inbox"
const PENDING_KIND = "routine-inbox-pending"
const PENDING_ITEM = "read"

const hostOf = (bot: Profile): HostConnection => ({ baseUrl: bot.baseUrl, apiKey: bot.apiKey })
const inboxOwner = (bot: Pick<Profile, "id" | "baseUrl">) => `${bot.id}\n${bot.baseUrl}`

const asText = (value: unknown) => (typeof value === "string" ? value : undefined)

/** Parses a host's inbox items, dropping anything malformed and keeping the newest first. */
function parseInboxItems(raw: unknown): InboxItem[] {
  if (!Array.isArray(raw)) return []
  const byId = new Map<string, InboxItem>()
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
    const value = entry as Record<string, unknown>
    const id = asText(value.id)?.trim()
    const jobId = asText(value.job_id)?.trim()
    const run = asText(value.run)?.trim()
    const name = asText(value.name)
    const text = asText(value.text)
    const at = typeof value.at === "number" && Number.isFinite(value.at) ? Math.floor(value.at) : 0
    if (!id || id.length > 512 || !jobId || !run || name === undefined || text === undefined)
      continue
    if (at <= 0) continue
    const readAt =
      typeof value.read_at === "number" && Number.isFinite(value.read_at) && value.read_at > 0
        ? Math.floor(value.read_at)
        : undefined
    const chatId = asText(value.chat_id) || undefined
    byId.set(id, {
      id,
      jobId,
      run,
      name,
      text,
      at,
      ...(readAt !== undefined ? { readAt } : {}),
      ...(chatId ? { chatId } : {}),
    })
  }
  return [...byId.values()].sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

interface Reading {
  running: Promise<void>
  again: boolean
}

interface RunState {
  item: InboxItem | null | undefined
  at: number
}

interface BotState {
  feature?: boolean
  unread?: InboxItem[]
  at: number
  /** Items read here, hidden from every answer this session even before the host agrees. */
  hidden: Set<string>
  /** Read ids the host has not yet confirmed; kept on the device so a reload still hides them. */
  pending: Set<string>
  pendingLoaded: boolean
  pendingLoading?: Promise<void>
  pendingSaving?: Promise<void>
  reading?: Reading
  runs: Map<string, RunState>
  readingRuns: Map<string, Reading>
}

const states = new Map<string, BotState>()
const told = new Set<(owner: string) => void>()

function stateOf(owner: string): BotState {
  let state = states.get(owner)
  if (!state) {
    state = {
      at: 0,
      hidden: new Set(),
      pending: new Set(),
      pendingLoaded: false,
      runs: new Map(),
      readingRuns: new Map(),
    }
    states.set(owner, state)
  }
  return state
}

function tell(owner: string) {
  for (const listener of [...told]) listener(owner)
}

onDeviceCleared(() => {
  const owners = [...states.keys()]
  states.clear()
  for (const owner of owners) tell(owner)
})

function visibleList(state: BotState, items: InboxItem[]): InboxItem[] {
  return items
    .filter((item) => item.readAt === undefined && !state.hidden.has(item.id))
    .sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

function ensurePending(bot: Profile, state: BotState): Promise<void> {
  if (state.pendingLoaded) return Promise.resolve()
  if (state.pendingLoading) return state.pendingLoading
  state.pendingLoading = (async () => {
    try {
      const kept = await keptAnswer<string[]>(bot.baseUrl, PENDING_KIND, PENDING_ITEM)
      const ids = Array.isArray(kept?.value) ? kept.value : []
      for (const id of ids) {
        if (typeof id !== "string" || !id) continue
        state.pending.add(id)
        state.hidden.add(id)
      }
    } catch {
      // Nothing stored yet, or storage unreadable: start with no pending reads.
    } finally {
      state.pendingLoaded = true
      state.pendingLoading = undefined
    }
  })()
  return state.pendingLoading
}

async function savePending(bot: Profile, state: BotState): Promise<void> {
  const next = (state.pendingSaving ?? Promise.resolve())
    .then(async () => {
      const ids = [...state.pending]
      if (ids.length) await keepAnswer(bot.baseUrl, PENDING_KIND, PENDING_ITEM, ids)
      else await forgetAnswer(bot.baseUrl, PENDING_KIND, PENDING_ITEM)
    })
    .catch(() => undefined)
  state.pendingSaving = next
  await next
}

/** Drops sent ids the host's unread list no longer carries; ids it still lists stay pending. */
async function settlePending(
  bot: Profile,
  state: BotState,
  sent: string[],
  left: InboxItem[],
  listed: boolean,
) {
  if (!listed) return
  const leftIds = new Set(left.map((item) => item.id))
  let changed = false
  for (const id of sent) {
    if (leftIds.has(id)) continue
    if (state.pending.delete(id)) changed = true
  }
  if (changed) await savePending(bot, state)
}

interface RefreshOptions {
  force?: boolean
  background?: boolean
}

function refreshUnread(
  bot: Profile,
  { force = false, background = false }: RefreshOptions = {},
): Promise<void> {
  const owner = inboxOwner(bot)
  const state = stateOf(owner)
  if (state.reading) {
    if (force) state.reading.again = true
    return state.reading.running
  }
  if (!force && state.at && Date.now() - state.at < ROUTINES_MS / 2) return Promise.resolve()
  const reading: Reading = { running: Promise.resolve(), again: false }
  state.reading = reading
  reading.running = (async () => {
    try {
      await ensurePending(bot, state)
      const host = hostOf(bot)
      if (!(await hasFeature(host, INBOX_FEATURE))) {
        if (state.feature !== false) {
          state.feature = false
          tell(owner)
        }
        return
      }
      const wanted = [...state.pending]
      // A pending read is the reader's own act waiting to be delivered, so it is asked even while
      // the host's away hold stands.
      const ask = wanted.length ? "user" : "auto"
      const { value } = await readAnswer<InboxItem[]>(
        host.baseUrl,
        INBOX_KIND,
        "unread",
        async () => {
          if (wanted.length) {
            const answer = await pluginCall<{ items?: unknown }>(host, "/inbox/read", {
              body: { ids: wanted },
              signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
              background,
            })
            const listed = Array.isArray(answer?.items)
            const left = parseInboxItems(answer?.items)
            await settlePending(bot, state, wanted, left, listed)
            return visibleList(state, left)
          }
          const answer = await pluginCall<{ items?: unknown }>(host, "/inbox", {
            signal: AbortSignal.timeout(READ_TIMEOUT_MS),
            background,
          })
          return visibleList(state, parseInboxItems(answer?.items))
        },
        { ask },
      )
      state.feature = true
      state.unread = visibleList(state, value)
      state.at = Date.now()
      tell(owner)
    } catch {
      // The host is away or refused: the last answer stands.
    } finally {
      if (state.reading === reading) state.reading = undefined
      if (reading.again) {
        reading.again = false
        void refreshUnread(bot, { force: true, background })
      }
    }
  })()
  return reading.running
}

function refreshRun(
  bot: Profile,
  run: string,
  { force = false, background = false }: RefreshOptions = {},
): Promise<void> {
  const owner = inboxOwner(bot)
  const state = stateOf(owner)
  const active = state.readingRuns.get(run)
  if (active) {
    if (force) active.again = true
    return active.running
  }
  const existing = state.runs.get(run)
  if (!force && existing?.at && Date.now() - existing.at < ROUTINES_MS / 2) return Promise.resolve()
  const entry: RunState = existing ?? { item: undefined, at: 0 }
  state.runs.set(run, entry)
  const reading: Reading = { running: Promise.resolve(), again: false }
  state.readingRuns.set(run, reading)
  reading.running = (async () => {
    try {
      const host = hostOf(bot)
      if (!(await hasFeature(host, INBOX_FEATURE))) {
        state.feature = false
        entry.item = null
        entry.at = Date.now()
        tell(owner)
        return
      }
      const { value } = await readAnswer<{ item: InboxItem | null }>(
        host.baseUrl,
        INBOX_KIND,
        `run:${run}`,
        async () => {
          const answer = await pluginCall<{ items?: unknown }>(
            host,
            `/inbox?run=${encodeURIComponent(run)}`,
            { signal: AbortSignal.timeout(READ_TIMEOUT_MS), background },
          )
          const items = parseInboxItems(answer?.items)
          return { item: items.find((one) => one.run === run) ?? items[0] ?? null }
        },
      )
      state.feature = true
      entry.item = value.item
      entry.at = Date.now()
      tell(owner)
    } catch {
      if (entry.item === undefined) {
        entry.item = null
        entry.at = Date.now()
        tell(owner)
      }
    } finally {
      if (state.readingRuns.get(run) === reading) state.readingRuns.delete(run)
      if (reading.again) {
        reading.again = false
        void refreshRun(bot, run, { force: true, background })
      }
    }
  })()
  return reading.running
}

function useInboxWatch(
  bots: Profile[],
  refresh: (bot: Profile, options?: RefreshOptions) => void,
  extraKey = "",
): number {
  const signature = bots.length ? `${botsWatchKey(bots)}\n${extraKey}` : ""
  const [version, setVersion] = useState(0)
  const [back, setBack] = useState(0)
  const latest = useRef({ bots, refresh })
  useEffect(() => {
    latest.current = { bots, refresh }
  })
  useEffect(() => onReconnect(() => setBack((n) => n + 1)), [])
  useEffect(() => {
    const listener = (owner: string) => {
      if (latest.current.bots.some((bot) => inboxOwner(bot) === owner)) setVersion((n) => n + 1)
    }
    told.add(listener)
    return () => {
      told.delete(listener)
    }
  }, [])
  const streaming = useHostChanges(bots.length ? bots : NO_PROFILES, INBOX_KINDS, (botId) => {
    const { bots: current, refresh: read } = latest.current
    const bot = current.find((one) => one.id === botId)
    if (bot) read(bot, { force: true, background: true })
  })
  useEffect(() => {
    if (!signature || document.visibilityState === "hidden") return
    const { bots: current, refresh: read } = latest.current
    for (const bot of current) read(bot)
  }, [signature, back])
  useEffect(() => {
    if (!signature) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const readAll = () => {
      const { bots: current, refresh: read } = latest.current
      for (const bot of current) read(bot, { background: true })
    }
    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      if (document.visibilityState !== "visible") return
      timer = setTimeout(
        () => {
          timer = undefined
          readAll()
          schedule()
        },
        streaming ? SAFETY_MS : ROUTINES_MS,
      )
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (timer !== undefined) clearTimeout(timer)
        timer = undefined
        return
      }
      if (timer === undefined) {
        readAll()
        schedule()
      }
    }
    document.addEventListener("visibilitychange", onVisibility)
    schedule()
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [signature, streaming, back])
  return version
}

const readable = (bot: Profile) => Boolean(bot.baseUrl.trim())

/** Every given bot's unread answers by bot id, newest first. [] bots reads nothing. */
export function useInboxes(bots: Profile[]): Map<string, InboxItem[]> {
  const active = bots.filter(readable)
  useInboxWatch(active, (bot, options) => {
    void refreshUnread(bot, options)
  })
  const byBot = new Map<string, InboxItem[]>()
  for (const bot of active) {
    const state = states.get(inboxOwner(bot))
    if (!state || state.feature !== true || !state.unread) continue
    byBot.set(bot.id, visibleList(state, state.unread))
  }
  return byBot
}

/** One run's inbox item, read or not; undefined while reading, null when there is none. */
export function useInboxItem(
  bot: Profile | undefined,
  run: string | undefined,
): InboxItem | null | undefined {
  const shown = Boolean(bot && run && readable(bot))
  const watched = bot && shown ? [bot] : NO_PROFILES
  useInboxWatch(
    watched,
    (one, options) => {
      if (run) void refreshRun(one, run, options)
    },
    run ?? "",
  )
  if (!bot || !run || !shown) return null
  const state = states.get(inboxOwner(bot))
  const entry = state?.runs.get(run)
  return entry ? entry.item : undefined
}

/** Marks answers read: gone from `useInboxes` at once, then told to the host. */
export async function readInbox(bot: Profile, ids: string[]): Promise<void> {
  const wanted = [
    ...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0)),
  ]
  if (!wanted.length) return
  const owner = inboxOwner(bot)
  const state = stateOf(owner)
  for (const id of wanted) {
    state.pending.add(id)
    state.hidden.add(id)
  }
  tell(owner)
  await ensurePending(bot, state).catch(() => undefined)
  for (const id of wanted) {
    state.pending.add(id)
    state.hidden.add(id)
  }
  await savePending(bot, state).catch(() => undefined)
  try {
    const answer = await pluginCall<{ items?: unknown }>(hostOf(bot), "/inbox/read", {
      body: { ids: wanted },
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    })
    const listed = Array.isArray(answer?.items)
    const left = parseInboxItems(answer?.items)
    await settlePending(bot, state, wanted, left, listed)
    if (!listed) {
      state.at = 0
      tell(owner)
      return
    }
    state.feature = true
    state.at = Date.now()
    state.unread = visibleList(state, left)
    await keepAnswer(bot.baseUrl, INBOX_KIND, "unread", state.unread).catch(() => undefined)
    const readAt = Date.now()
    for (const [run, entry] of state.runs) {
      if (!entry.item || !wanted.includes(entry.item.id)) continue
      entry.item = { ...entry.item, readAt: entry.item.readAt ?? readAt }
      entry.at = readAt
      void keepAnswer(bot.baseUrl, INBOX_KIND, `run:${run}`, { item: entry.item }).catch(
        () => undefined,
      )
    }
    tell(owner)
  } catch {
    // The read still stands here; the pending set resends it with the next read of the inbox.
    state.at = 0
    tell(owner)
  }
}

async function noteStarted(bot: Profile, item: InboxItem, chatId: string) {
  const owner = inboxOwner(bot)
  const state = stateOf(owner)
  const at = Date.now()
  state.feature = true
  state.hidden.add(item.id)
  if (state.unread) {
    state.unread = state.unread.filter((one) => one.id !== item.id)
    void keepAnswer(bot.baseUrl, INBOX_KIND, "unread", state.unread).catch(() => undefined)
  }
  for (const [run, entry] of state.runs) {
    if (entry.item?.id !== item.id) continue
    entry.item = { ...entry.item, readAt: entry.item.readAt ?? at, chatId }
    entry.at = at
    void keepAnswer(bot.baseUrl, INBOX_KIND, `run:${run}`, { item: entry.item }).catch(
      () => undefined,
    )
  }
  if (state.pending.delete(item.id)) await savePending(bot, state)
  tell(owner)
}

/**
 * Starts a thread that already holds the answer and sends the reader's first words in it.
 * Answers the new chat's id, or undefined when it could not (after which nothing is left behind
 * and it can be tried again).
 */
export async function startFromInbox(
  bot: Profile,
  item: InboxItem,
  words: string,
  extra?: { files?: File[] },
): Promise<string | undefined> {
  let chat: Conversation | undefined
  try {
    const files = extra?.files?.length ? stage([], extra.files).staged : []
    chat = await createChat(bot.id, undefined, { title: item.name })
    await pluginCall<{ chat_id?: unknown; session_id?: unknown }>(
      hostOf(bot),
      `/inbox/${encodeURIComponent(item.id)}/chat`,
      {
        body: { chat_id: chat.id, session_id: chat.hermesSessionId },
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      },
    )
    const driver = new ChatDriver(bot.id, { server: bot.baseUrl, key: bot.apiKey }, chat.id)
    try {
      await driver.open()
      const sent = await driver.send(words, { files })
      if (!sent) throw new Error("The host didn't take the message.")
    } finally {
      driver.close()
    }
    try {
      await noteStarted(bot, item, chat.id)
    } catch {
      // Updating this device's inbox copy is not the start's to fail.
    }
    void syncChats([bot.id])
    return chat.id
  } catch {
    if (chat) {
      // Let the driver's copy finish its last write before removing the chat, so it cannot land
      // after the delete.
      await new Promise((resolve) => setTimeout(resolve, 0))
      await dropChats([chat.id]).catch(() => undefined)
    }
    return undefined
  }
}
