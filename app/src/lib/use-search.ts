/**
 * Search's data as it is drawn: the names this device holds, each host's look inside as it answers,
 * and the words of rooms and of chats this device keeps, which it looks through itself. Each bot is
 * asked by itself and answers in its own time, so one that is slow or away holds up no other.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useEffectEvent, useMemo, useState } from "react"

import type { Bot } from "@/components/bots"
import { drawnWordsOf } from "@/chat-next/fold"
import { CANVAS_FEATURES, listCanvases } from "@/lib/canvas-host"
import { db, type Conversation, type Profile } from "@/lib/db"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { answerKey, readAnswer } from "@/lib/host-answers"
import { listMeetings } from "@/lib/meetings-host"
import { PluginRefused, pluginInfo, type HostConnection } from "@/lib/plugin-info"
import { listProjects } from "@/lib/projects-host"
import { listMissions } from "@/lib/research-host"
import { membersOf } from "@/lib/room"
import { foldRoom } from "@/lib/room-log"
import { readJobs } from "@/lib/routines-host"
import {
  insideOf,
  matches,
  wordsOf,
  type Answer,
  type Cut,
  type Findable,
  type Inside,
  type Said,
} from "@/lib/search"
import { SEARCH_FEATURE, searchInside, type HostHit, type HostHitKind } from "@/lib/search-host"
import {
  insidesOf,
  plainText,
  readersOf,
  sessionKey,
  thingPath,
  thingsOf,
  type KeptLists,
} from "@/lib/search-things"
import { listShelf } from "@/lib/shelf-host"

/** How long the typing rests before the hosts are asked. */
const TYPING_MS = 160
/** How often opening Search reads the hosts' lists again. */
const LISTS_MS = 60_000

const hostOf = ({ baseUrl, apiKey }: Profile): HostConnection => ({ baseUrl, apiKey })

/** Each kept list, by the name `host-answers.ts` holds it under. */
const LISTS: [keyof KeptLists, item: string][] = [
  ["meetings", "list"],
  ["research", "list"],
  ["canvases", "list"],
  ["shelf", "list"],
  ["routines", "jobs"],
  ["projects", "list"],
]

const listsRead = new Map<string, number>()

/** Reads one bot's lists again, one after another, so what its places hold is found by name. */
async function readLists(profile: Profile, reader: boolean) {
  const host = hostOf(profile)
  if (Date.now() - (listsRead.get(host.baseUrl) ?? 0) < LISTS_MS) return
  listsRead.set(host.baseUrl, Date.now())
  const has = (await pluginInfo(host))?.features ?? []
  const reads: [boolean, (signal: AbortSignal) => Promise<unknown>][] = [
    [has.includes("meetings"), (signal) => listMeetings(host, signal)],
    [has.includes("research"), (signal) => listMissions(host, signal)],
    [
      has.includes(CANVAS_FEATURES.canvas),
      (signal) => readAnswer(host.baseUrl, "canvases", "list", () => listCanvases(host, signal)),
    ],
    [true, (signal) => readJobs(host, signal)],
    [reader && has.includes("shelf"), (signal) => listShelf(host, signal)],
    [
      reader && has.includes("projects"),
      (signal) => readAnswer(host.baseUrl, "projects", "list", () => listProjects(host, signal)),
    ],
  ]
  for (const [offered, read] of reads)
    // A list that can't be read leaves the one this device keeps.
    if (offered) await read(AbortSignal.timeout(READ_TIMEOUT_MS)).catch(() => undefined)
}

/** What the hosts last answered, by bot, as this device keeps it. */
function useKeptLists(profiles: readonly Profile[]) {
  const key = profiles.map((p) => p.baseUrl).join("\n")
  return useLiveQuery(async () => {
    const keys = profiles.flatMap((p) =>
      LISTS.map(([list, item]) => answerKey(p.baseUrl, list, item)),
    )
    const rows = await db.hostAnswers.where("key").anyOf(keys).toArray()
    return new Map(
      profiles.map((p): [string, KeptLists] => [
        p.id,
        Object.fromEntries(
          rows.filter((row) => row.host === p.baseUrl).map((row) => [row.kind, row.body]),
        ),
      ]),
    )
  }, [key])
}

const NO_LISTS: ReadonlyMap<string, KeptLists> = new Map()

/** One bot's last answer, and the words it was asked for. */
interface Heard {
  words: string
  answer: Exclude<Answer, "asking">
  hits: HostHit[]
  /** The kinds its host holds more of than it answered. */
  cut: HostHitKind[]
}

async function ask(host: HostConnection, words: string, signal: AbortSignal): Promise<Heard> {
  const none = (answer: Heard["answer"]): Heard => ({ words, answer, hits: [], cut: [] })
  const info = await pluginInfo(host)
  if (!info) return none("away")
  if (!info.features.includes(SEARCH_FEATURE)) return none("old")
  try {
    const { hits, missed, cut } = await searchInside(host, words, signal)
    return { words, answer: missed ? "failed" : "in", hits, cut }
  } catch (error) {
    if (!(error instanceof PluginRefused)) return none("away")
    return none(error.status === 404 ? "old" : "failed")
  }
}

/** What each bot's host found inside, asked afresh as the words change. */
function useHeard(words: string, bots: readonly Bot[], profiles: ReadonlyMap<string, Profile>) {
  const [heard, setHeard] = useState<ReadonlyMap<string, Heard>>(new Map())
  const up = bots.filter((b) => b.presence !== "offline" && profiles.has(b.id)).map((b) => b.id)
  // One letter starts a word of nearly everything, and says nothing yet.
  const asks = words.length > 1 || /[^\0-\x7f]/.test(words)
  const askAll = useEffectEvent((signal: AbortSignal) => {
    for (const id of up)
      void ask(hostOf(profiles.get(id)!), words, signal).then((one) => {
        if (!signal.aborted) setHeard((was) => new Map(was).set(id, one))
      })
  })
  const key = up.join("\n")
  useEffect(() => {
    if (!asks) return
    const controller = new AbortController()
    const timer = setTimeout(() => askAll(controller.signal), TYPING_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [asks, words, key])
  const answers: Record<string, Answer> = {}
  for (const { id, presence } of bots) {
    const one = heard.get(id)
    answers[id] =
      presence === "offline"
        ? "away"
        : // A host that was too old or couldn't be reached stays so until it says otherwise, so its
          // face and its kept rows don't come and go with every letter.
          one && (one.words === words || one.answer === "old" || one.answer === "away")
          ? one.answer
          : asks
            ? "asking"
            : "in"
  }
  return { heard, answers }
}

/** What this device can look through itself, by thing: its rooms, and the chats of bots it can't ask. */
type Lines = ReadonlyMap<string, Said[]>
const NO_LINES: Lines = new Map()

async function readLines(
  chats: readonly Conversation[],
  away: ReadonlySet<string>,
  bots: ReadonlyMap<string, Bot>,
) {
  const lines = new Map<string, Said[]>()
  const rooms = chats.filter((chat) => chat.room && bots.has(chat.profileId))
  for (const room of rooms) {
    const log = await db.roomLog.where("roomId").equals(room.id).toArray()
    lines.set(
      thingPath(room.profileId, "room", room.id),
      foldRoom(log, membersOf(room)).flatMap((row) =>
        row.kind === "notice" || !row.text
          ? []
          : [
              {
                text: plainText(row.text),
                ...(row.kind === "user" ? { mine: true } : { by: row.name }),
              },
            ],
      ),
    )
  }
  for (const chat of chats) {
    if (chat.room || !away.has(chat.profileId)) continue
    const rows = await db.sessionRows
      .where("[session+set+pos]")
      .between([chat.hermesSessionId, "live", -Infinity], [chat.hermesSessionId, "live", Infinity])
      .toArray()
    if (!rows.length) continue
    const by = bots.get(chat.profileId)?.name
    lines.set(
      sessionKey(chat.profileId, chat.hermesSessionId),
      rows.flatMap(({ row }) => {
        const text = plainText(drawnWordsOf(row))
        return text ? [{ text, ...(row.role === "user" ? { mine: true } : { by }) }] : []
      }),
    )
  }
  return lines
}

export interface SearchData {
  things: Findable[]
  answers: Record<string, Answer>
  inside: Inside[]
  cut: Cut[]
}

export function useSearch(
  query: string,
  bots: readonly Bot[],
  profiles: readonly Profile[],
  chats: readonly Conversation[],
  now: number,
): SearchData {
  const typed = useMemo(() => wordsOf(query), [query])
  const words = typed.join(" ")
  const owners = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles])
  const faces = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots])
  const searched = useMemo(() => profiles.filter((p) => faces.has(p.id)), [profiles, faces])

  const lists = useKeptLists(searched) ?? NO_LISTS
  const freshen = useEffectEvent(() => {
    const readers = readersOf(bots)
    for (const p of searched) void readLists(p, readers.has(p.id))
  })
  useEffect(() => freshen(), [])

  const things = useMemo(() => thingsOf(bots, chats, lists, now), [bots, chats, lists, now])
  const byId = useMemo(() => new Map(things.map((thing) => [thing.id, thing])), [things])
  const sessions = useMemo(
    () =>
      new Map(
        chats.flatMap((chat): [string, Findable][] => {
          const bot = encodeURIComponent(chat.profileId)
          const thing = chat.main
            ? byId.get(`/bot/${bot}/chat`)
            : (byId.get(thingPath(chat.profileId, "chat", chat.id)) ?? undefined)
          return thing ? [[sessionKey(chat.profileId, chat.hermesSessionId), thing]] : []
        }),
      ),
    [chats, byId],
  )

  const { heard, answers } = useHeard(words, bots, owners)
  const away = bots.filter((b) => answers[b.id] === "away").map((b) => b.id)
  const awayKey = away.join("\n")
  const [lines, setLines] = useState<Lines>(NO_LINES)
  const loadLines = useEffectEvent(() => readLines(chats, new Set(away), faces))
  const looks = typed.length > 0
  const known = chats.length > 0
  useEffect(() => {
    if (!looks || !known) return
    let gone = false
    void loadLines().then(
      (read) => !gone && setLines(read),
      () => undefined,
    )
    return () => {
      gone = true
    }
  }, [looks, known, awayKey])

  const inside = useMemo(() => {
    const readers = [...readersOf(bots)].flatMap((id) => faces.get(id) ?? [])
    const found = new Map<string, Inside>()
    for (const [id, one] of heard) {
      const bot = faces.get(id)
      if (!bot) continue
      // Words typed on from the ones a host answered keep the lines that still hold them, until it
      // answers these.
      const hits =
        one.words === words
          ? one.hits
          : words.startsWith(one.words)
            ? one.hits.filter((hit) => matches(hit.text, typed))
            : []
      for (const hit of insidesOf(bot, hits, { things: byId, sessions, readers, now }))
        found.set(hit.thing.id, hit)
    }
    for (const [key, said] of lines) {
      const thing = byId.get(key) ?? sessions.get(key)
      if (!thing || found.has(thing.id)) continue
      const one = insideOf(thing, said, typed)
      if (one) found.set(thing.id, one)
    }
    return [...found.values()].sort((a, b) => b.thing.at - a.thing.at)
  }, [bots, faces, heard, words, typed, byId, sessions, lines, now])

  const cut = useMemo(
    () =>
      [...heard].flatMap(([bot, one]) =>
        one.words === words && faces.has(bot) ? one.cut.map((kind): Cut => ({ bot, kind })) : [],
      ),
    [heard, words, faces],
  )

  return { things, answers, inside, cut }
}
