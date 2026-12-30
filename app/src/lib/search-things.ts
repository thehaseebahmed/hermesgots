/**
 * Everything Search knows by name on this device: a row for each chat, code session and room, and
 * what each host last answered of its meetings, research, canvases, shelf, routines and projects.
 * A thing's id is the address it opens at, so what was open last is found by it too.
 */
import type { Bot } from "@/components/bots"
import { lenWords, stamp } from "@/components/meetings-data"
import type { HostCanvas } from "@/lib/canvas-host"
import type { Conversation } from "@/lib/db"
import type { HostMeeting } from "@/lib/meeting-plan"
import type { HostProject } from "@/lib/project-board"
import type { HostMission } from "@/lib/research-plan"
import { membersOf } from "@/lib/room"
import { memberLabel } from "@/lib/room-log"
import { routinesOf, wordsOf as scheduleWords } from "@/lib/routine-plan"
import type { Findable, Inside, Said, SearchKind } from "@/lib/search"
import type { HostHit } from "@/lib/search-host"
import type { HostShelfItem } from "@/lib/shelf-host"
import { isThread, kindOf, titleOf, whenOf } from "@/lib/threads"
import { oneLine, plainLine } from "@/lib/words"

/** What one host last answered, as `host-answers.ts` keeps it. */
export interface KeptLists {
  meetings?: { meetings: HostMeeting[] }
  research?: { missions: HostMission[] }
  canvases?: HostCanvas[]
  shelf?: { items: HostShelfItem[] }
  routines?: unknown[]
  projects?: HostProject[]
}

const PAGE: Record<SearchKind, string> = {
  chat: "threads",
  code: "threads",
  room: "rooms",
  meeting: "meetings",
  research: "research",
  canvas: "canvas",
  shelf: "shelf",
  routine: "routines",
  project: "projects",
}

export const thingPath = (bot: string, kind: SearchKind, id: string) =>
  `/bot/${encodeURIComponent(bot)}/${PAGE[kind]}/${encodeURIComponent(id)}`

/** The host a bot is on: its bots share one shelf and one list of projects. */
const originOf = (bot: Bot) => bot.origin ?? bot.host

/** The first bot of each host, which stands for what the host keeps once. */
export function readersOf(bots: readonly Bot[]): Set<string> {
  const seen = new Set<string>()
  const readers = new Set<string>()
  for (const bot of bots) {
    if (seen.has(originOf(bot))) continue
    seen.add(originOf(bot))
    readers.add(bot.id)
  }
  return readers
}

/** A text's words on one line, without the Markdown they were written in. */
export const plainText = (text: string) =>
  text
    .split(/\n\s*\n/)
    .flatMap((block) => plainLine(block) ?? [])
    .join(" ") ||
  (oneLine(text) ?? "")

export function thingsOf(
  bots: readonly Bot[],
  chats: readonly Conversation[],
  lists: ReadonlyMap<string, KeptLists>,
  now: number,
): Findable[] {
  const byId = new Map(bots.map((bot) => [bot.id, bot]))
  const readers = readersOf(bots)
  const things: Findable[] = []
  const add = (
    bot: Bot,
    kind: SearchKind,
    id: string,
    at: number,
    title: string,
    line = "",
    when = at ? whenOf(at, now) : "",
  ) => {
    const to = thingPath(bot.id, kind, id)
    things.push({
      id: to,
      kind,
      bot,
      title: oneLine(title) ?? "Untitled",
      line: oneLine(line) ?? "",
      at,
      when,
      to,
    })
  }
  for (const chat of chats) {
    const bot = byId.get(chat.profileId)
    if (!bot) continue
    if (chat.main) {
      const to = `/bot/${encodeURIComponent(bot.id)}/chat`
      const { updatedAt: at } = chat
      things.push({
        id: to,
        kind: "chat",
        bot,
        title: bot.name,
        line: "",
        at,
        when: whenOf(at, now),
        to,
        main: true,
      })
      continue
    }
    if (!isThread(chat)) continue
    const kind = kindOf(chat)
    const line =
      kind === "room"
        ? membersOf(chat).map(memberLabel).filter(Boolean).join(", ")
        : (chat.lastLine as string | undefined)
    add(bot, kind === "session" ? "code" : kind, chat.id, chat.updatedAt, titleOf(chat), line)
  }
  for (const bot of bots) {
    const kept = lists.get(bot.id)
    if (!kept) continue
    for (const m of kept.meetings?.meetings ?? [])
      add(
        bot,
        "meeting",
        m.id,
        m.createdAt,
        m.title || "Meeting",
        m.duration ? lenWords(m.duration) : "",
      )
    for (const m of kept.research?.missions ?? [])
      add(bot, "research", m.id, m.updatedAt, m.title || m.input, m.goal)
    for (const c of kept.canvases ?? [])
      add(bot, "canvas", c.id, Math.max(c.at, c.docsAt), c.title, c.archived ? "Archived" : "")
    for (const r of routinesOf({ jobs: kept.routines ?? [] }))
      // A routine's row says when it runs next, not when it was last changed.
      add(
        bot,
        "routine",
        r.id,
        r.lastRunAt ?? 0,
        r.name,
        r.enabled ? scheduleWords(r) : "Paused",
        "",
      )
    if (!readers.has(bot.id)) continue
    for (const s of kept.shelf?.items ?? [])
      add(
        bot,
        "shelf",
        s.id,
        s.created_at,
        s.title || s.url || s.file_name || "Untitled",
        s.take || s.summary,
      )
    for (const p of kept.projects ?? [])
      add(
        bot,
        "project",
        p.id,
        p.lastActiveAt ?? p.createdAt,
        p.name,
        p.description ?? p.folders.map((f) => f.label ?? f.path.split("/").at(-1)).join(", "),
      )
  }
  return things.sort((a, b) => b.at - a.at)
}

/** One bot's answer as things of this device's: a chat it doesn't list yet has no page to open. */
export function insidesOf(
  bot: Bot,
  hits: readonly HostHit[],
  {
    things,
    sessions,
    readers,
    now,
  }: {
    things: ReadonlyMap<string, Findable>
    /** Each chat's thing, by the bot and the session Hermes keeps it under. */
    sessions: ReadonlyMap<string, Findable>
    readers: readonly Bot[]
    now: number
  },
): Inside[] {
  return hits.flatMap((hit) => {
    const thing =
      hit.kind === "chat"
        ? sessions.get(sessionKey(bot.id, hit.id))
        : thingOf(hit.kind === "shelf" ? readerFor(bot, readers) : bot, hit, things, now)
    if (!thing) return []
    const line = (text: string, mine?: boolean): Said => ({
      text: plainText(text),
      ...(hit.kind === "chat" ? (mine ? { mine } : { by: bot.name }) : {}),
    })
    const said: Said = {
      ...line(hit.text, hit.mine),
      ...(hit.second === undefined ? {} : { at: stamp(Math.floor(hit.second)) }),
    }
    const round = [
      ...(hit.before ? [line(hit.before.text, hit.before.mine)] : []),
      said,
      ...(hit.after ? [line(hit.after.text, hit.after.mine)] : []),
    ]
    return [{ thing, said, round, count: hit.count }]
  })
}

export const sessionKey = (bot: string, session: string) => `${bot}\n${session}`

const readerFor = (bot: Bot, readers: readonly Bot[]) =>
  readers.find((one) => originOf(one) === originOf(bot)) ?? bot

/** The thing a hit is in, by the name this device has for it, or the host's where it has none yet. */
function thingOf(
  bot: Bot,
  hit: HostHit,
  things: ReadonlyMap<string, Findable>,
  now: number,
): Findable {
  const to = thingPath(bot.id, hit.kind, hit.id)
  const { kind, at } = hit
  return (
    things.get(to) ?? {
      id: to,
      kind,
      bot,
      title: oneLine(hit.title) ?? "Untitled",
      line: "",
      at,
      when: at ? whenOf(at, now) : "",
      to,
    }
  )
}
