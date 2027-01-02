/**
 * The host reads the Projects and Code places share: the clock their days are told by, the server's
 * projects, the sessions' pull requests and a read asked once per key while its feature is offered.
 *
 * Every one of them is asked through `host-answers.ts`, so what a host answered is what the screen
 * opens on. What the network being gone gates is the *polling*, never the read: a read answered from
 * the device's own copy is what a screen offline is for, and a hook that skipped it would draw nothing
 * on the one screen the copy exists for (`host-reads.ts`, ADR 0291).
 */
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react"

import { readTodos } from "@/chat-next/api"
import type { SessionTodos } from "@/chat-next/todos"
import { onDeviceCleared, type Conversation, type Profile } from "@/lib/db"
import { equal } from "@/lib/equal"
import { isRefusal } from "@/lib/host-refusal"
import { READ_TIMEOUT_MS, SAFETY_MS } from "@/lib/freshness"
import { readAnswer } from "@/lib/host-answers"
import { NO_KINDS, NO_PROFILES, useHostChanges } from "@/lib/host-stream"
import type { HostConnection } from "@/lib/plugin-info"
import { DONE_WINDOW_MS, type HostProject, type PullRequest } from "@/lib/project-board"
import { listProjects, readSessionPrs } from "@/lib/projects-host"
import { onReconnect } from "@/lib/reach"
import { useOnline } from "@/lib/use-reach"
import { HOST_UNREACHABLE } from "@/lib/words"

/** How often the list is read again: soon while a project clones, now and then otherwise. */
const CLONING_MS = 3_000
const LIST_MS = 30_000
const PRS_MS = 60_000
const TODOS_MS = 20_000

const PROJECT_KINDS = ["projects"] as const
const PR_KINDS = ["projects", "runs", "session", "closes"] as const
const TODO_KINDS = ["runs", "session"] as const

const lastLists = new Map<string, HostProject[]>()
const listKey = (host: HostConnection, key: string) => `${host.baseUrl}\n${key}`

/**
 * The last project list a host answered for one reader, kept in memory so a screen that opens
 * again draws its project names at once and lets the fresh answer replace them.
 */
export function keptProjectList(
  host: HostConnection | undefined,
  key: string,
): HostProject[] | undefined {
  return host ? lastLists.get(listKey(host, key)) : undefined
}

onDeviceCleared(() => lastLists.clear())

/**
 * A count of this device's network coming back, for a read that should be made again when it does.
 * The read itself is not gated on the network: a copy answers it either way.
 */
function useReconnects() {
  const [back, setBack] = useState(0)
  useEffect(() => onReconnect(() => setBack((n) => n + 1)), [])
  return back
}

/** The server's projects, read again soon while one clones and now and then otherwise — and not
 *  polled at all while this device has no network, which is what opening the app on a plane is. */
export function useProjectList(
  host: HostConnection | undefined,
  offered: boolean,
  key: string,
  profile?: Profile,
) {
  const [held, setHeld] = useState<{ key: string; projects?: HostProject[]; failed?: boolean }>()
  const [round, setRound] = useState(0)
  const kept = keptProjectList(host, key)
  const mine = held?.key === key ? held : kept ? { key, projects: kept } : undefined
  const cloning = Boolean(mine?.projects?.some((p) => p.status === "cloning"))
  // Only the timer is gated: the read runs online or from the copy, and again on reconnect.
  const online = useOnline()
  const back = useReconnects()
  const streaming = useHostChanges(
    host && offered && profile ? [profile] : NO_PROFILES,
    PROJECT_KINDS,
    () => setRound((n) => n + 1),
  )
  useEffect(() => {
    if (!host || !offered) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
    const cacheKey = listKey(host, key)
    readAnswer(host.baseUrl, "projects", "list", () => listProjects(host, signal)).then(
      ({ value: projects }) => {
        if (controller.signal.aborted) return
        lastLists.set(cacheKey, projects)
        setHeld({ key, projects })
      },
      // A failed read keeps what the screen already shows.
      () =>
        !controller.signal.aborted &&
        setHeld((was) => ({
          key,
          projects: was?.key === key ? was.projects : undefined,
          failed: true,
        })),
    )
    return () => controller.abort()
  }, [host, offered, key, round, back])
  useEffect(() => {
    if (!host || !offered || !online) return
    const timer = setTimeout(
      () => setRound((n) => n + 1),
      streaming ? SAFETY_MS : cloning ? CLONING_MS : LIST_MS,
    )
    return () => clearTimeout(timer)
  }, [host, offered, cloning, round, online, streaming])
  return {
    projects: mine?.projects,
    failed: Boolean(mine?.failed),
    reread: () => setRound((n) => n + 1),
  }
}

/**
 * The last pull requests each host answered, kept in memory so a board that opens again draws its
 * sections at once. `order` is when the host was asked, not when it answered, so a slow answer to
 * an older question never replaces a newer one.
 */
let lastPrs = new Map<string, { prs: PullRequest[]; order: number }>()
let prOrder = 0
let prClearedAt = 0
const prKey = (host: HostConnection, session: string) =>
  [host.baseUrl, host.apiKey, session].join("\n")
const prListeners = new Set<() => void>()
const readLastPrs = () => lastPrs
function subscribePrs(listen: () => void) {
  prListeners.add(listen)
  return () => {
    prListeners.delete(listen)
  }
}
function setLastPrs(next: typeof lastPrs) {
  lastPrs = next
  for (const listen of prListeners) listen()
}
onDeviceCleared(() => {
  prClearedAt = ++prOrder
  setLastPrs(new Map())
})

/** Keeps one answer. The device's own copy (`kept`) only fills in for a session with none. */
function rememberPrs(
  host: HostConnection,
  { value, kept }: { value: Record<string, PullRequest[]>; kept: boolean },
  asked: number,
) {
  if (asked < prClearedAt) return
  const order = kept ? 0 : asked
  const next = new Map(lastPrs)
  let changed = false
  for (const [session, prs] of Object.entries(value)) {
    const key = prKey(host, session)
    const last = lastPrs.get(key)
    if (last && last.order >= order) continue
    if (last && equal(last.prs, prs)) {
      last.order = order
      continue
    }
    next.set(key, { prs, order })
    changed = true
  }
  if (changed) setLastPrs(next)
}

export interface SessionPrGroup {
  host: HostConnection
  sessions: Conversation[]
  profile?: Profile
}

/**
 * The pull requests of the sessions a board draws, across each bot's own host connection: those
 * still open, and those that changed within Done's week. A session the host couldn't answer for
 * keeps what this device holds.
 */
export function useSessionPrsGroups(groups: SessionPrGroup[], offered: boolean, now: number) {
  const asked = (sessions: Conversation[]) =>
    sessions
      .filter((c) => !c.resolvedAt || now - c.updatedAt < DONE_WINDOW_MS)
      .map((c) => c.hermesSessionId)
      .sort()
  const signature = groups
    .map((g) => [g.host.baseUrl, g.host.apiKey, ...asked(g.sessions)].join("\n"))
    .join("\n\n")
  const held = useSyncExternalStore(subscribePrs, readLastPrs)
  const [round, setRound] = useState(0)
  // As the project list: the read is answered either way, and only the poll waits for a network.
  const online = useOnline()
  const back = useReconnects()
  const watched = groups.flatMap((g) => (g.profile ? [g.profile] : []))
  const streaming = useHostChanges(watched, PR_KINDS, () => setRound((n) => n + 1))
  const ask = useEffectEvent((untilUnmount: AbortSignal) => {
    const signal = AbortSignal.any([untilUnmount, AbortSignal.timeout(READ_TIMEOUT_MS)])
    const order = ++prOrder
    for (const { host, sessions } of groups) {
      const ids = asked(sessions)
      if (!ids.length) continue
      void readAnswer(host.baseUrl, "session-prs", ids.join("\n"), () =>
        readSessionPrs(host, ids, signal),
      ).then(
        (answer) => {
          if (!untilUnmount.aborted) rememberPrs(host, answer, order)
        },
        () => {},
      )
    }
  })
  useEffect(() => {
    if (!offered || !signature) return
    const controller = new AbortController()
    const read = () => ask(controller.signal)
    read()
    const timer = online
      ? setInterval(read, streaming ? SAFETY_MS : PRS_MS)
      : undefined
    return () => {
      controller.abort()
      if (timer !== undefined) clearInterval(timer)
    }
  }, [offered, signature, round, online, back, streaming])
  return {
    forSession: (host: HostConnection | undefined, session: string) =>
      host ? held.get(prKey(host, session))?.prs : undefined,
    reread: () => setRound((n) => n + 1),
  }
}

export function useSessionPrs(
  host: HostConnection | undefined,
  offered: boolean,
  sessions: Conversation[],
  now: number,
  profile?: Profile,
) {
  return useSessionPrsGroups(
    host ? [{ host, sessions, ...(profile ? { profile } : {}) }] : [],
    offered,
    now,
  )
}

export interface WorkingGroup {
  host: HostConnection
  /** The Hermes sessions running on it now. */
  sessions: string[]
  profile?: Profile
}

interface TodoPoll {
  botId: string
  read: () => void
  stop: () => void
}

/** Reads one session's to-do list now and then, until the function it returns is called. */
function pollTodos(
  host: HostConnection,
  id: string,
  onList: (list: SessionTodos) => void,
  stats: { botId: string; pace: () => number },
): TodoPoll {
  const connection = { server: host.baseUrl, key: host.apiKey }
  const controller = new AbortController()
  const { signal } = controller
  // Older pages are searched once; after that a new list is on the newest page.
  let scanned = false
  let stopped = false
  const read = async () => {
    let list = await readTodos(connection, id, signal)
    if (!list && !scanned) list = await readTodos(connection, id, signal, { allPages: true })
    if (signal.aborted) return
    scanned = true
    if (list) onList(list)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    if (stopped) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (stopped) return
      void read()
        .catch(() => undefined)
        .finally(schedule)
    }, stats.pace())
  }
  void read()
    .catch(() => undefined)
    .finally(schedule)
  return {
    botId: stats.botId,
    read: () => void read().catch(() => undefined),
    stop: () => {
      stopped = true
      controller.abort()
      clearTimeout(timer)
    },
  }
}

/** The last list each session's poll read, kept across mounts so a returning row draws its ring at once. */
const heldTodos = new Map<string, SessionTodos>()
const KEPT_TODOS = 100

function rememberTodos(key: string, list: SessionTodos) {
  heldTodos.delete(key)
  heldTodos.set(key, list)
  for (const oldest of heldTodos.keys()) {
    if (heldTodos.size <= KEPT_TODOS) break
    heldTodos.delete(oldest)
  }
}

/**
 * The to-do lists of the sessions running now, by session, for their Code rows' rings. Each session
 * is polled on its own, so a slow host holds up no other row and a session that starts or ends has
 * no other list read again.
 */
export function useWorkingTodos(groups: WorkingGroup[]) {
  const [held, setHeld] = useState<Record<string, SessionTodos | undefined>>({})
  const [polls] = useState(() => new Map<string, TodoPoll>())
  const wanted = new Map(
    groups.flatMap(({ host, sessions, profile }) =>
      sessions.map(
        (id) =>
          [
            [host.baseUrl, host.apiKey, id].join("\n"),
            { host, id, botId: profile?.id ?? "" },
          ] as const,
      ),
    ),
  )
  const signature = [...wanted.keys()].sort().join("\n\n")
  const watched = groups.flatMap((g) => (g.profile ? [g.profile] : []))
  const streaming = useHostChanges(watched, TODO_KINDS, (botId) => {
    for (const poll of polls.values()) if (poll.botId === botId) poll.read()
  })
  const pace = useRef(streaming)
  useEffect(() => {
    pace.current = streaming
  }, [streaming])
  const follow = useEffectEvent(() => {
    for (const [key, poll] of polls)
      if (!wanted.has(key)) {
        poll.stop()
        polls.delete(key)
      }
    for (const [key, { host, id, botId }] of wanted)
      if (!polls.has(key))
        polls.set(
          key,
          pollTodos(
            host,
            id,
            (list) => {
              rememberTodos(key, list)
              setHeld((was) => (equal(was[key], list) ? was : { ...was, [key]: list }))
            },
            { botId, pace: () => (pace.current ? SAFETY_MS : TODOS_MS) },
          ),
        )
  })
  useEffect(() => follow(), [signature])
  useEffect(
    () => () => {
      for (const poll of polls.values()) poll.stop()
      polls.clear()
    },
    [polls],
  )
  const lists: Record<string, SessionTodos | undefined> = {}
  for (const [key, { id }] of wanted) {
    const list = held[key] ?? heldTodos.get(key)
    if (list) lists[id] = list
  }
  return lists
}

export interface HostReadOptions<T> {
  /** Whether the read is offered now; nothing is asked while false. */
  offered: boolean
  /** One read of the host. */
  read: (host: HostConnection, signal: AbortSignal) => Promise<T>
  /** The key the read's answer is held under, so a changed item reads again. */
  key: string
  /** The host-answer cache slot the read belongs to. */
  cache: { kind: string; item: string }
  /** The bot this read follows, so its change frames wake it and its host's timer drops. */
  profile?: Profile
  /** The change kinds that wake this read. */
  kinds?: readonly string[]
}

/**
 * A read of the host's, asked once per key while its feature is offered, and answered from the copy
 * this device keeps when the host cannot be asked (ADR 0292). It is made again when this device's
 * network comes back, since the reason it could not reach the host is gone.
 */
export function useHostRead<T>(host: HostConnection | undefined, options: HostReadOptions<T>) {
  const { offered, key, cache, profile, kinds } = options
  const [held, setHeld] = useState<{ key: string; value?: T; failed?: boolean; said?: string }>()
  const [round, setRound] = useState(0)
  const ask = useEffectEvent((h: HostConnection, signal: AbortSignal) => options.read(h, signal))
  const { kind, item } = cache
  const back = useReconnects()
  useHostChanges(
    host && offered && profile ? [profile] : NO_PROFILES,
    kinds ?? NO_KINDS,
    () => setRound((n) => n + 1),
  )
  useEffect(() => {
    if (!host || !offered) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
    readAnswer(host.baseUrl, kind, item, () => ask(host, signal), { ask: "user" }).then(
      ({ value }) => !controller.signal.aborted && setHeld({ key, value }),
      (error: unknown) =>
        !controller.signal.aborted &&
        setHeld({
          key,
          failed: true,
          said: isRefusal(error) && error.message.trim() ? error.message : HOST_UNREACHABLE,
        }),
    )
    return () => controller.abort()
  }, [host, offered, key, kind, item, back, round])
  const mine = held?.key === key ? held : undefined
  return { value: mine?.value, failed: Boolean(mine?.failed), said: mine?.said }
}
