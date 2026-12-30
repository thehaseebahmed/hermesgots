/**
 * Threads with a real bot: its side chats from this device's copy of its chat list, their waits and
 * runs from its host, and the routines it still runs today (for the sidebar's Later group). The hub
 * draws the list in its middle and the box or the selection bar in its dock, so this hands back each
 * part.
 */
import { useEffect, useEffectEvent, useMemo, type RefObject } from "react"

import type { Bot } from "@/components/bots"
import type { Thread } from "@/components/threads-data"
import { useThreadsList, type ThreadsSend } from "@/components/threads-screen"
import type { ThreadStartCarry } from "@/lib/thread-start-carry"
import type { Profile } from "@/lib/db"
import { NO_RUNS, useLiveRuns } from "@/lib/live-runs"
import { endedWith, useNoticeNews } from "@/lib/notice-news"
import type { HostConnection } from "@/lib/plugin-info"
import { laterToday, useHostJobs } from "@/lib/routines-today"
import { tell } from "@/lib/tell"
import { fillLines, legacyTitle, lineClock } from "@/lib/thread-lines"
import {
  archiveThreads,
  removeThreads,
  renameThread,
  toggleMute,
  togglePin,
} from "@/lib/thread-marks"
import { seatingBots } from "@/lib/rooms"
import { isArchived, isThread, threadsOf } from "@/lib/threads"
import { useMinute } from "@/lib/use-minute"
import { useAllChats, useAllProfiles, useProfile } from "@/lib/shared-records"

const NO_PROFILES: Profile[] = []

export function useThreadsPlace(
  bot: Bot,
  bots: Bot[],
  {
    onScreen,
    onOpen,
    onNew,
    onStartWith,
    onNewScreen,
    carry,
    onRemoved,
    onBack,
    onSearch,
    backTo,
    homeRow,
  }: {
    /** Whether the list shows anywhere: off screen, its routines and lines aren't read. */
    onScreen: boolean
    onOpen: (t: Thread) => void
    /** Back out of the page, to the page it was opened over. */
    onBack?: () => void
    /** The bar's search button: opens the search page. */
    onSearch?: () => void
    backTo?: string
    /** The Threads list is the page row's own hub page, with no Back row. */
    homeRow?: boolean
    onNew: (text: string, extra?: ThreadsSend) => void
    onStartWith?: (how: "talk", text: string, extra?: ThreadsSend) => void
    /** Opens the blank new thread page from the Threads list's box. */
    onNewScreen?: (extra?: ThreadsSend) => void
    carry?: RefObject<ThreadStartCarry | undefined>
    /** Threads just deleted, so the one open can be left. */
    onRemoved?: (ids: string[]) => void
  },
) {
  const profile = useProfile(bot.id)
  // The bot's own chats, and every room its roster seats it in, whichever bot carried the record here,
  // with the bots each room seats for its faces.
  const all = useAllChats()
  const profiles = useAllProfiles()
  const read = useMemo(() => {
    if (!all || !profiles) return undefined
    const seating = new Map<string, string[]>()
    const chats = all.filter((chat) => {
      if (!chat.room) return chat.profileId === bot.id
      const seated = seatingBots(chat, profiles).map((seat) => seat.id)
      if (!seated.includes(bot.id)) return false
      seating.set(chat.id, seated)
      return true
    })
    return { chats, seating }
  }, [all, profiles, bot.id])
  const chats = read?.chats
  const seating = read?.seating
  const server = profile?.baseUrl
  const key = profile?.apiKey
  const host = useMemo<HostConnection | undefined>(
    () => (server !== undefined && key !== undefined ? { baseUrl: server, apiKey: key } : undefined),
    [server, key],
  )
  const watched = useMemo(() => (profile ? [profile] : NO_PROFILES), [profile])
  const live = useLiveRuns(watched).get(bot.id) ?? NO_RUNS
  // A notice that landed with the app closed is an end too, though the host may answer none for it.
  const news = useNoticeNews()
  const runs = useMemo(() => ({ ...live, ended: endedWith(live.ended, news) }), [live, news])
  const jobs = useHostJobs(onScreen ? profile : undefined)
  const later = useMemo(() => laterToday(jobs ?? []), [jobs])
  const now = useMinute()
  const rows = useMemo(() => {
    const threads = threadsOf(chats ?? [], runs, now)
    // A room's members as the faces of the bots its roster seats on this device, in roster order.
    return threads.map((t) =>
      t.kind === "room"
        ? {
            ...t,
            faces: (seating?.get(t.id) ?? []).flatMap((id) => {
              const face = bots.find((b) => b.id === id)
              return face ? [face] : []
            }),
          }
        : t,
    )
  }, [chats, runs, now, bots, seating])

  // The lines the shown rows lack, a few sessions at a time: only the rows a list shows, keyed by
  // what makes one due, so a write elsewhere in the table doesn't start another pass. A title an
  // older build kept local is landed wherever its record is, even outside the list's rows.
  const due = (chats ?? []).filter((chat) => {
    if (chat.room) return false
    if (legacyTitle(chat) !== undefined) return true
    if (!isThread(chat) || isArchived(chat) || chat.resolvedAt) return false
    return ((chat.lineAt as number | undefined) ?? 0) < lineClock(chat, runs)
  })
  const dueKey = due.map((chat) => `${chat.id}:${lineClock(chat, runs)}`).join(",")
  const fill = useEffectEvent(() => {
    if (profile && due.length) void fillLines(profile, due, runs)
  })
  useEffect(() => {
    if (onScreen && dueKey) fill()
  }, [onScreen, dueKey])

  const marks = {
    pin: (t: Thread) => (profile ? togglePin(profile, t.id) : undefined),
    mute: (t: Thread) => toggleMute(t.id),
    rename: (t: Thread, title: string) =>
      profile ? renameThread(profile, t.id, title) : undefined,
    archive: (ids: string[], archived: boolean) =>
      profile ? archiveThreads(profile, ids, archived) : undefined,
    remove: (ids: string[]) => (profile ? removeThreads(profile, ids) : undefined),
  }
  const list = useThreadsList({
    botName: bot.name,
    botId: bot.id,
    connection: host && { server: host.baseUrl, key: host.apiKey },
    rows,
    onBack,
    onSearch,
    backTo,
    homeRow,
    marks,
    onOpen,
    onNew,
    onStartWith,
    onNewScreen,
    carry,
    shown: Boolean(homeRow),
    say: tell,
    onRemoved,
  })
  return { ...list, rows, later, jobs }
}
