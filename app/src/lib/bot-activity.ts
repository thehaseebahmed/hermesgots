/**
 * Every bot's activity for the hub chrome: each bot's live presence from its runs and how many runs
 * ended unread in its threads, code sessions and rooms. The hub watches every enabled bot's runs so
 * the face's count and Roster can tell the reader another bot has news without leaving the one they
 * are with; the current bot's own rows stay the threads list's, which reads the same rule.
 */
import { useMemo } from "react"

import type { Bot } from "@/components/bots"
import { livePresence, newsOf } from "@/lib/attention"
import type { Conversation, Profile } from "@/lib/db"
import { NO_RUNS, useLiveRuns } from "@/lib/live-runs"
import { endedWith, useNoticeNews } from "@/lib/notice-news"
import { seats } from "@/lib/rooms"
import { useAllChats } from "@/lib/shared-records"

const NO_CHATS: Conversation[] = []

export function useBotsActivity(bots: Bot[], profiles: Profile[]): Bot[] {
  const live = useLiveRuns(profiles)
  const chats = useAllChats()
  const news = useNoticeNews()
  return useMemo(() => {
    const allChats = chats ?? NO_CHATS
    const rooms = allChats.filter((chat) => Boolean(chat.room))
    return bots.map((bot) => {
      const runs = live.get(bot.id) ?? NO_RUNS
      const read = Object.keys(news).length
        ? { ...runs, ended: endedWith(runs.ended, news) }
        : runs
      const own = allChats.filter((chat) => chat.profileId === bot.id && !chat.room)
      const activity = newsOf(
        [...own, ...rooms.filter((room) => seats(room, bot.id, profiles))],
        read,
      )
      const presence = livePresence(bot.presence, runs)
      const unread = activity.unread
      const status =
        unread > 0 && presence !== "offline" && !bot.status ? `${unread} unread` : bot.status
      return {
        ...bot,
        presence,
        ...(unread > 0 ? { news: unread } : {}),
        ...(status !== undefined ? { status } : {}),
      }
    })
  }, [bots, live, chats, news, profiles])
}
