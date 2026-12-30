/**
 * The notices this device received with the app closed, as news of their threads: the session each
 * is about and the moment it landed (`tray-reads.ts`'s `newsArrivals`). The phone wrote it when the
 * run ended, so a host that has restarted since, and answers no end for it in `/runs/live`, still
 * leaves the dot standing. Kept on this device only, in one settings row, for a day.
 *
 * A Mark as read pressed in the tray is the other half: it reads its chat through the moment the
 * notice reported, here as on the thread itself.
 */
import { useLiveQuery } from "dexie-react-hooks"

import { db } from "@/lib/db"
import { recordRead } from "@/lib/read-sync"
import { ARRIVAL_MS, type Arrival, type TrayRead } from "@/lib/tray-reads"

const KEY = "notice-news"
/** The most sessions kept; the oldest go first. */
const KEEP = 200

type News = Record<string, number>

const EMPTY: News = {}

async function read(): Promise<News> {
  return ((await db.settings.get(KEY))?.value as News | undefined) ?? EMPTY
}

/** Keeps each arrival's moment, the latest per session, dropping what is a day old. */
export async function noteArrivals(arrivals: readonly Arrival[], now = Date.now()) {
  if (!arrivals.length) return
  await db.transaction("rw", db.settings, async () => {
    const kept: News = { ...(await read()) }
    for (const one of arrivals) kept[one.session] = Math.max(one.at, kept[one.session] ?? 0)
    const fresh = Object.entries(kept)
      .filter(([, at]) => now - at <= ARRIVAL_MS)
      .sort(([, a], [, b]) => b - a)
      .slice(0, KEEP)
    await db.settings.put({ key: KEY, value: Object.fromEntries(fresh) })
  })
}

/** Reads each tray press's chat through the moment it covered, here and on the chat's host. */
export async function readTrayPresses(reads: readonly TrayRead[]) {
  await Promise.all(
    reads.map(async (press) => {
      const through = Math.max(press.at, press.through ?? 0)
      await recordRead(press.chat, through)
    }),
  )
}

/** The kept arrivals, by session, a day old at most: an end the list's dot reads beside the host's own. */
export function useNoticeNews(): News {
  return useLiveQuery(() => read().then((news) => freshNews(news, Date.now())), [], EMPTY)
}

/** The arrivals still inside their day: a device that heard none since still drops the old ones. */
export function freshNews(news: News, now: number): News {
  const fresh = Object.entries(news).filter(([, at]) => now - at <= ARRIVAL_MS)
  return fresh.length === Object.keys(news).length ? news : Object.fromEntries(fresh)
}

/** A session's latest end: the host's, or a notice's that landed later. */
export function endedWith(ended: Record<string, number>, news: News): Record<string, number> {
  if (!Object.keys(news).length) return ended
  const merged = { ...ended }
  for (const [session, at] of Object.entries(news))
    merged[session] = Math.max(at, merged[session] ?? 0)
  return merged
}
