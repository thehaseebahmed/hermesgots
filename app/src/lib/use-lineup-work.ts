/**
 * Every bot's threads, sessions and rooms on this device as one list, newest first, each row carrying
 * its bot. Lineup's Bots, Threads and Code pages read it, and so does the sidebar beside any page
 * while Lineup is on.
 */
import { useEffect, useEffectEvent, useMemo } from "react"

import type { Bot } from "@/components/bots"
import type { LaterRow, Thread } from "@/components/threads-data"
import type { Conversation, Profile } from "@/lib/db"
import { NO_RUNS, useLiveRuns, type LiveRuns } from "@/lib/live-runs"
import { endedWith, useNoticeNews } from "@/lib/notice-news"
import { seatingBots } from "@/lib/rooms"
import { laterRuns, useBotsJobs } from "@/lib/routines-today"
import { botChat, botWords } from "@/lib/chats"
import { NO_MESSAGES } from "@/lib/words"
import { fillLines, legacyTitle, lineClock } from "@/lib/thread-lines"
import { isArchived, isThread, threadOf, waitOf, whenOf } from "@/lib/threads"
import { daysBefore } from "@/lib/days"
import { useMinute } from "@/lib/use-minute"
import { NO_PROFILES } from "@/lib/host-stream"
import { useAllChats } from "@/lib/shared-records"

const NO_CHATS: Conversation[] = []

export interface LineupWork {
  rows: Thread[]
  /** A row per bot: its main chat, the last to speak first. */
  mains: Thread[]
  later: LaterRow[]
  /** The routine each Later row belongs to: whose it is, by the row's id. */
  laterBot: Map<string, string>
  chats: Conversation[]
  runs: Map<string, LiveRuns>
  jobs: Map<string, unknown[]>
  /** Whose thread this is, for the marks a row's menu makes. */
  ownerOf: (id: string) => Profile | undefined
}

/** `on` is whether Lineup is drawn at all; `onScreen` whether a list of rows shows now. */
export function useLineupWork(
  bots: Bot[],
  profiles: Profile[],
  { on, onScreen }: { on: boolean; onScreen: boolean },
): LineupWork {
  const watched = on ? profiles : NO_PROFILES
  const chats = useAllChats(on) ?? NO_CHATS
  const live = useLiveRuns(watched)
  const news = useNoticeNews()
  const jobs = useBotsJobs(onScreen ? watched : NO_PROFILES)
  const now = useMinute()

  const runs = useMemo(() => {
    const read = new Map<string, LiveRuns>()
    for (const p of watched) {
      const own = live.get(p.id) ?? NO_RUNS
      read.set(p.id, { ...own, ended: endedWith(own.ended, news) })
    }
    return read
  }, [watched, live, news])
  const faces = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots])

  const rows = useMemo(
    () =>
      chats
        .filter((chat) => isThread(chat) && faces.has(chat.profileId))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((chat): Thread => {
          const bot = faces.get(chat.profileId)!
          const row = threadOf(chat, runs.get(chat.profileId) ?? NO_RUNS, now)
          // A room is several bots' already, and wears their faces.
          return chat.room
            ? {
                ...row,
                faces: seatingBots(chat, watched).flatMap((seat) => faces.get(seat.id) ?? []),
              }
            : { ...asLeft(row, bot), bot }
        }),
    [chats, faces, runs, now, watched],
  )

  const groups = useMemo(() => {
    const byBot = new Map<string, Conversation[]>()
    for (const chat of chats) {
      const mine = byBot.get(chat.profileId)
      if (mine) mine.push(chat)
      else byBot.set(chat.profileId, [chat])
    }
    return byBot
  }, [chats])
  const mains = useMemo(
    () =>
      bots
        .map((bot) => {
          const own = groups.get(bot.id) ?? []
          return { bot, chat: botChat(own, bot.id), words: botWords(own, bot.id) }
        })
        .sort((a, b) => (b.chat?.updatedAt ?? 0) - (a.chat?.updatedAt ?? 0))
        .map(({ bot, chat, words }) => mainRow(bot, chat, words, runs.get(bot.id) ?? NO_RUNS, now)),
    [bots, groups, runs, now],
  )

  const { later, laterBot } = useMemo(() => {
    const laterBot = new Map<string, string>()
    const later = [...jobs].flatMap(([id, mine]) => {
      const bot = faces.get(id)
      return laterRuns(mine).map((row) => {
        // Two hosts can give two routines one id, so the row's own names its bot too.
        const key = `${id}/${row.id}`
        laterBot.set(key, id)
        return { ...row, id: key, bot }
      })
    })
    later.sort((a, b) => a.at - b.at)
    return { later: later.map(({ at: _at, ...row }): LaterRow => row), laterBot }
  }, [jobs, faces])

  // The lines the shown rows lack, each asked of its own bot's host.
  const due = onScreen
    ? chats.filter((chat) => {
        if (chat.room || !faces.has(chat.profileId)) return false
        if (legacyTitle(chat) !== undefined) return true
        if (!chat.main && (!isThread(chat) || isArchived(chat) || chat.resolvedAt)) return false
        const clock = lineClock(chat, runs.get(chat.profileId) ?? NO_RUNS)
        return ((chat.lineAt as number | undefined) ?? 0) < clock
      })
    : NO_CHATS
  const dueKey = due
    .map((chat) => `${chat.id}:${lineClock(chat, runs.get(chat.profileId) ?? NO_RUNS)}`)
    .join(",")
  const fill = useEffectEvent(() => {
    // Hosts side by side, so one that is away never holds up another's lines.
    for (const p of watched) {
      const mine = due.filter((chat) => chat.profileId === p.id)
      if (mine.length) void fillLines(p, mine, runs.get(p.id) ?? NO_RUNS)
    }
  })
  useEffect(() => {
    if (dueKey) fill()
  }, [dueKey])

  const ownerOf = (id: string) => {
    const owner = chats.find((chat) => chat.id === id)?.profileId
    return profiles.find((p) => p.id === owner)
  }
  return { rows, mains, later, laterBot, chats, runs, jobs, ownerOf }
}

/** What a row says while its bot's host is away: its last line, not a run nobody can see. */
function asLeft(row: Thread, bot: Bot): Thread {
  if (bot.presence !== "offline" || row.state === "resolved") return row
  return { ...row, state: undefined, reason: undefined }
}

/**
 * One bot's chat as a row titled with the bot: it opens the bot's Main (`botChat`), and its line is
 * the bot's newest words (`botWords`) — the Main's own when it has any.
 */
function mainRow(
  bot: Bot,
  chat: Conversation | undefined,
  words: string | undefined,
  runs: LiveRuns,
  now: number,
): Thread {
  if (!chat)
    return {
      id: bot.id,
      kind: "chat",
      title: bot.name,
      line: words ?? NO_MESSAGES,
      when: "",
      day: Number.MAX_SAFE_INTEGER,
      bot,
    }
  const session = chat.hermesSessionId
  const wait = waitOf(chat, runs)
  const helpers = runs.subagents[session] ?? 0
  const waking = runs.waking[session] ?? 0
  const jobs = runs.jobs[session]?.length ?? 0
  const working = runs.running.has(session) || helpers > 0 || waking > 0 || jobs > 0
  const readAt = typeof chat.readAt === "number" ? chat.readAt : 0
  return asLeft(
    {
      id: bot.id,
      kind: "chat",
      title: bot.name,
      line: working ? "Working" : (words ?? NO_MESSAGES),
      when: whenOf(chat.updatedAt, now),
      day: daysBefore(chat.updatedAt, now),
      state: wait ? "waiting" : working ? "working" : undefined,
      ...wait,
      unread: (runs.ended[session] ?? 0) > Math.max(readAt, chat.createdAt),
      bot,
    },
    bot,
  )
}
