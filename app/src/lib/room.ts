/**
 * A room on this device (ADR 0116): its words are the Host's log, read by sequence and kept here once
 * drawn, so a visited room opens with its host away; who is answering, what it waits on and whether
 * it takes a send are what the last read said, and nothing of this device's own. The app is never in
 * the loop the Host works in: a send is one append, and the rounds run on the Host with the app shut.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { writeRoomRecord } from "@/lib/chat-sync"
import { db, ROOM_LOG_ROWS, type Conversation, type Profile } from "@/lib/db"
import { equal } from "@/lib/equal"
import { CHAT_IDLE_MS, CHAT_POLL_MS, ROOM_NEEDS_MS, SAFETY_MS } from "@/lib/freshness"
import { NO_PROFILES, useHostChanges } from "@/lib/host-stream"
import { PluginRefused, type HostConnection } from "@/lib/plugin-info"
import {
  approveInRoom,
  answerInRoom,
  createRoom,
  readRoom,
  sendToRoom,
  stopRoom,
  uploadToRoom,
  type RoomApproval,
  type RoomAsk,
  type RoomAsked,
  type RoomRead,
} from "@/lib/room-host"
import {
  askingEvent,
  foldRoom,
  newestSeq,
  queuedMembers,
  workingMembers,
  type RoomAttachment,
  type RoomEvent,
  type RoomMember,
} from "@/lib/room-log"
import { makerOf } from "@/lib/room-seats"
import { randomId } from "@/lib/utils"

/** What a room is called until its Host or a rename names it (ADR 0215). */
export const ROOM_NAME = "Chat room"

/** The fewest and most bots a room seats. */
export const ROOM_SEATS = { min: 2, max: 6 } as const

/**
 * The seats a set of bots makes, one per bot: a member id minted here, the bot's profile as its
 * handle (a profile name is already unique on its Host) and its name to be addressed by.
 */
export function roomSeats(bots: Profile[]): RoomMember[] {
  return bots.map((bot) => ({
    memberId: randomId(),
    profile: bot.hermesProfile ?? "",
    handle: bot.hermesProfile ?? "",
    displayName: bot.name,
  }))
}

/**
 * Makes a room of the picked bots on their Host and writes its row: made through the earliest pick
 * whose connection seats them all, where the create seats the rest (ADR 0128, 0129). Answers the
 * room's id and the bot it was made through.
 */
export async function startRoom(
  picks: Profile[],
  seatable: (bot: Profile) => readonly string[] | undefined,
  roomId = randomId(),
): Promise<{ roomId: string; maker: Profile; seated: string[] }> {
  const maker =
    picks[makerOf(picks.map((bot) => ({ profile: bot.hermesProfile, seatable: seatable(bot) })))]
  const host = { baseUrl: maker.baseUrl, apiKey: maker.apiKey }
  const record = await createRoom(host, roomId, ROOM_NAME, roomSeats(picks))
  const { seated = [], ...entry } = record
  await writeRoomRecord(roomId, entry, maker.id)
  return { roomId, maker, seated }
}

/** How many of the plugin's pages one read follows, so a long room can't hold a read for ever. */
const MAX_PAGES = 5

/** What the device keeps on a room's row from reading its page for the list (never synced). */
export interface RoomNeeds {
  /** The Host's clock for the room at this reading, so a room it hasn't moved isn't read. */
  at: number
  /** The sequence of the reply that ends addressed to `@user`, where the page ends on one. */
  seq?: number
  /** How many approvals and questions the Host held for the reader at that read. */
  waits?: number
}

/** A room's members as its record names them. */
export const membersOf = (chat: Conversation | undefined): RoomMember[] =>
  ((chat?.room as { members?: RoomMember[] } | undefined)?.members ?? []) as RoomMember[]

/** Whether a room waits on the reader: an approval or question held, or an `@user` not yet drawn. */
export function needsYou(chat: Conversation): boolean {
  const needs = chat.roomNeeds as RoomNeeds | undefined
  if (!needs) return false
  if ((needs.waits ?? 0) > 0) return true
  return needs.seq !== undefined && needs.seq > ((chat.roomSeenSeq as number | undefined) ?? 0)
}

const pageRange = (roomId: string) =>
  db.roomLog.where("[roomId+seq]").between([roomId, 0], [roomId, Number.MAX_SAFE_INTEGER])

/** The newest sequence this device holds: where its next read starts. */
async function readMark(roomId: string) {
  return (await pageRange(roomId).last())?.seq ?? 0
}

/** One room's delta, followed page by page to its newest row (at most `MAX_PAGES`). */
async function follow(host: HostConnection, roomId: string, signal?: AbortSignal) {
  const since = await readMark(roomId)
  let found = await readRoom(host, roomId, since || undefined, signal)
  for (let pages = 1; found.hasMore && pages < MAX_PAGES; pages += 1) {
    const next = await readRoom(host, roomId, found.cursor, signal)
    found = { ...next, events: [...found.events, ...next.events] }
  }
  return found
}

/** What a read brought, kept where a reload finds it, and held to the Host's own newest row. */
async function keep(roomId: string, found: RoomRead) {
  await db.transaction("rw", db.roomLog, async () => {
    if (found.events.length)
      await db.roomLog.bulkPut(found.events.map((event) => ({ ...event, roomId })))
    // The Host is the only authority on its log: a row above its newest is one it never wrote.
    if (found.latestSeq)
      await db.roomLog
        .where("[roomId+seq]")
        .between([roomId, found.latestSeq + 1], [roomId, Number.MAX_SAFE_INTEGER])
        .delete()
    const held = await db.roomLog.where("roomId").equals(roomId).count()
    if (held > ROOM_LOG_ROWS) {
      const keys = await pageRange(roomId).primaryKeys()
      await db.roomLog.bulkDelete(keys.slice(0, held - ROOM_LOG_ROWS))
    }
  })
}

const reading = new Set<string>()
const tried = new Map<string, number>()

/**
 * One room's page read for the list rather than its screen: what this device hasn't got is merged,
 * and what the page ends asking for is written on the row, so a room that needs the reader says so
 * before anyone opens it. The read mark stays where it is: only the room's own screen moves it.
 */
export async function readNeeds(chat: Conversation, host: HostConnection) {
  const id = chat.id
  if (reading.has(id)) return
  if (Date.now() - (tried.get(id) ?? 0) < ROOM_NEEDS_MS) return
  reading.add(id)
  tried.set(id, Date.now())
  try {
    const found = await follow(host, id)
    await keep(id, found)
    const members = found.room.members.length ? found.room.members : membersOf(chat)
    const asked = askingEvent(await pageRange(id).toArray(), members)
    const next: RoomNeeds = {
      at: chat.updatedAt,
      ...(asked ? { seq: asked.seq } : {}),
      ...(found.waiting.length ? { waits: found.waiting.length } : {}),
    }
    const held = await db.conversations.get(id)
    // A reading that says what the row already says costs no write: every write wakes the lists.
    if (held?.room && !equal(held.roomNeeds, next))
      await db.conversations.update(id, { roomNeeds: next })
  } catch {
    // A room this device can't read says nothing new; its row keeps the reading it has.
  } finally {
    reading.delete(id)
  }
}

/** The change kinds a room read follows on the host stream. */
const ROOM_KINDS = ["room"] as const

/**
 * Keeps the listed rooms' marks read: a room the Host moved since its last reading is read. The
 * Host's own clock, not the record's, says so: a glance or a pin moves the record and no wait.
 */
export function useRoomNeeds(
  rooms: Conversation[],
  hostOf: (room: Conversation) => HostConnection | undefined,
  on: boolean,
  profileOf?: (room: Conversation) => Profile | undefined,
) {
  const due = rooms.filter(
    (room) => (room.roomNeeds as RoomNeeds | undefined)?.at !== room.updatedAt,
  )
  const key = due.map((room) => `${room.id}:${room.updatedAt}`).join(",")
  const latest = useRef({ due, hostOf, profileOf })
  const watched = [
    ...new Map(
      rooms.flatMap((room) => {
        const profile = profileOf?.(room)
        return profile ? [[profile.id, profile] as const] : []
      }),
    ).values(),
  ]
  useHostChanges(on ? watched : NO_PROFILES, ROOM_KINDS, (botId) => {
    const { due: now, hostOf: hostFor, profileOf: profileFor } = latest.current
    for (const room of now) {
      if (profileFor?.(room)?.id !== botId) continue
      const host = hostFor(room)
      if (host) void readNeeds(room, host)
    }
  })
  useEffect(() => {
    latest.current = { due, hostOf, profileOf }
  })
  useEffect(() => {
    if (!on || !key) return
    for (const room of latest.current.due) {
      const host = latest.current.hostOf(room)
      if (host) void readNeeds(room, host)
    }
  }, [on, key])
}

/** The live state a room's screen draws beside its log. */
export interface RoomLive {
  name: string
  members: RoomMember[]
  /** The member ids the Host has at work now, in its order; queued ones apart. */
  working: string[]
  queued: string[]
  /** The Host says the room works but names no member (an older gateway, or between turns). */
  busy: boolean
  waiting: RoomAsk[]
  canStop?: boolean
  canSend?: boolean
  /** The last read failed: the room draws what it holds, read-only. */
  away?: boolean
  /** The room this reading is of, so it never draws in another. */
  roomId?: string
}

const AT_REST: RoomLive = {
  name: "",
  members: [],
  working: [],
  queued: [],
  busy: false,
  waiting: [],
}

/** A send the Host refused for one of its files, so the composer can mark that file. */
export class RoomFileRefused extends Error {
  readonly file: string
  constructor(message: string, file: string) {
    super(message)
    this.file = file
  }
}

/** The ids a failed send minted, by room, so its retry is the same message to the Host. */
const failed = new Map<
  string,
  { key: string; eventId: string; uploads: Map<string, RoomAttachment | string> }
>()
const sendKey = (said: string, files: File[]) =>
  [said, ...files.map((f) => `${f.name}:${f.size}:${f.lastModified}`)].join("\u0000")

/**
 * A room's first message, sent as it is made. Where it fails, the words go back in the box and the
 * room's own send retries them under the same event id, so a send that landed is not posted twice.
 */
export async function sendFirst(host: HostConnection, roomId: string, words: string) {
  const said = words.trim()
  const eventId = randomId()
  failed.set(roomId, { key: sendKey(said, []), eventId, uploads: new Map() })
  await sendToRoom(host, roomId, eventId, said, [])
  failed.delete(roomId)
}

/**
 * One room's screen: its rows folded from the page this device keeps, and the live state of the
 * Host's last answer. It reads as it opens and on the host stream's `room` frames, with a timer at
 * `SAFETY_MS` while the stream is open, or otherwise every `CHAT_POLL_MS` while a member works and
 * every `CHAT_IDLE_MS` at rest, and only while the screen shows.
 */
export function useRoom(
  chat: Conversation | undefined,
  host: HostConnection | undefined,
  onScreen = true,
  profile?: Profile,
) {
  const roomId = chat?.id
  const [reading, setLive] = useState<RoomLive>(AT_REST)
  // A reading belongs to its room: another room draws at rest until its own first read lands.
  const live = reading.roomId === roomId ? reading : AT_REST
  const rows = useLiveQuery(async () => (roomId ? pageRange(roomId).toArray() : []), [roomId])
  const busy = useRef(false)
  const [tick, setTick] = useState(0)
  // The chat is a live-query object, new on every write, so the read takes its members through a ref.
  const chatNow = useRef(chat)
  useEffect(() => {
    chatNow.current = chat
  })
  const read = useCallback(async () => {
    if (!roomId || !host || busy.current) return
    busy.current = true
    try {
      const found = await follow(host, roomId)
      await keep(roomId, found)
      const members = found.room.members.length ? found.room.members : membersOf(chatNow.current)
      setLive((held) => {
        const next: RoomLive = {
          name: found.room.name,
          members,
          working: workingMembers(members, found.activity).flatMap((m) => m.memberId ?? []),
          queued: queuedMembers(members, found.activity).flatMap((m) => m.memberId ?? []),
          busy: found.working,
          waiting: found.waiting,
          canStop: found.canStop,
          canSend: found.canSend,
          roomId,
        }
        return equal(next, held) ? held : next
      })
    } catch (error) {
      // A read that failed is no claim about the room: no one is drawn at work, and a refused
      // read (a room the Host no longer has) stops taking sends.
      const refused = error instanceof PluginRefused && error.status >= 400 && error.status < 500
      setLive((held) => ({
        ...(held.roomId === roomId ? held : AT_REST),
        roomId,
        working: [],
        queued: [],
        busy: false,
        away: true,
        ...(refused ? { canSend: false } : {}),
      }))
    } finally {
      busy.current = false
    }
  }, [roomId, host])

  const atWork = live.busy || live.working.length > 0 || live.queued.length > 0
  const streaming = useHostChanges(
    onScreen && roomId && host && profile ? [profile] : NO_PROFILES,
    ROOM_KINDS,
    () => setTick((n) => n + 1),
  )
  useEffect(() => {
    if (!onScreen || !roomId || !host) return
    void read()
    const every = window.setInterval(
      () => {
        if (document.visibilityState === "visible") void read()
      },
      streaming ? SAFETY_MS : atWork ? CHAT_POLL_MS : CHAT_IDLE_MS,
    )
    return () => window.clearInterval(every)
  }, [onScreen, roomId, host, read, atWork, tick, streaming])

  const after = () => setTick((n) => n + 1)

  /** One message into the room: its files to the room's store first, then the words naming them. */
  const send = useCallback(
    async (words: string, files: File[] = []) => {
      const said = words.trim()
      if (!roomId || !host || (!said && !files.length)) return
      const key = sendKey(said, files)
      const kept = failed.get(roomId)
      const held = kept?.key === key ? kept : undefined
      const eventId = held?.eventId ?? randomId()
      const uploads = held?.uploads ?? new Map<string, RoomAttachment | string>()
      failed.set(roomId, { key, eventId, uploads })
      try {
        const manifests: RoomAttachment[] = []
        for (const file of files) {
          const slot = `${file.name}:${file.size}:${file.lastModified}`
          const got = uploads.get(slot)
          if (got && typeof got !== "string") {
            manifests.push(got)
            continue
          }
          const uploadId = got ?? randomId()
          uploads.set(slot, uploadId)
          try {
            const manifest = await uploadToRoom(host, roomId, file, uploadId)
            uploads.set(slot, manifest)
            manifests.push(manifest)
          } catch (error) {
            throw new RoomFileRefused(
              error instanceof Error ? error.message : String(error),
              file.name,
            )
          }
        }
        const sent = await sendToRoom(host, roomId, eventId, said, manifests)
        // The Host's own row goes on the page at once, only where it is the next one owed.
        if (sent && sent.seq === (await readMark(roomId)) + 1)
          await db.roomLog.put({ ...sent, roomId })
        failed.delete(roomId)
      } finally {
        after()
      }
    },
    [roomId, host],
  )

  const act = useCallback(
    async (work: (host: HostConnection, roomId: string) => Promise<void>) => {
      if (!roomId || !host) return
      try {
        await work(host, roomId)
      } finally {
        after()
      }
    },
    [roomId, host],
  )
  const approve = useCallback(
    (approval: RoomApproval, choice: "once" | "deny") =>
      act((h, id) => approveInRoom(h, id, approval, choice)),
    [act],
  )
  const answer = useCallback(
    (asked: RoomAsked, answers: Record<string, string | string[]>) =>
      act((h, id) => answerInRoom(h, id, asked, answers)),
    [act],
  )
  const stop = useCallback(() => act((h, id) => stopRoom(h, id, randomId())), [act])

  const members = live.members.length ? live.members : membersOf(chat)
  const folded = useMemo(() => foldRoom((rows ?? []) as RoomEvent[], members), [rows, members])
  // Drawing the room is reading it: the newest row on screen is this device's mark (ADR 0116).
  const drawn = newestSeq(folded)
  useEffect(() => {
    if (!roomId || !drawn || !onScreen) return
    void (async () => {
      const held = await db.conversations.get(roomId)
      if (held?.room && ((held.roomSeenSeq as number | undefined) ?? 0) < drawn)
        await db.conversations.update(roomId, { roomSeenSeq: drawn })
    })()
  }, [roomId, drawn, onScreen])

  return {
    live: { ...live, members },
    rows: folded,
    loaded: rows !== undefined,
    send,
    approve,
    answer,
    stop,
  }
}
