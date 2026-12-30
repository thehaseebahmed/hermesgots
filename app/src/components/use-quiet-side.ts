/**
 * What the quiet sidebar holds in Storybook: every sample bot's threads, and which bot, thread or
 * place is open. The rail, the sidebar and the phone's menu draw this one state, so a resize keeps it.
 */
import { useState } from "react"

import { BOTS, botById, needYou, type Bot } from "./bots"
import type { PlaceId } from "./places"
import { BUSY_THREADS, SAMPLE_THREADS, settled, type QuietThread } from "./quiet-side-data"

export type QuietSideStart =
  | "day"
  | "busy"
  | "calm"
  | "threads"
  | "find"
  | "places"
  | "edit"
  | "roster"
  | "lineup"
  | "offline"
  | "empty"

const SEEDED = Object.keys(SAMPLE_THREADS)

function firstThreads(start: QuietSideStart): Record<string, QuietThread[]> {
  const { hermes } = SAMPLE_THREADS
  switch (start) {
    case "busy":
      return { ...SAMPLE_THREADS, hermes: BUSY_THREADS }
    case "calm":
      return { ...SAMPLE_THREADS, hermes: hermes.filter((t) => t.state === "read") }
    case "offline":
      return {
        ...SAMPLE_THREADS,
        hermes: hermes.map((t) => (t.state === "working" ? { ...t, state: "paused" } : t)),
      }
    case "empty":
      return { ...SAMPLE_THREADS, hermes: [] }
    default:
      return SAMPLE_THREADS
  }
}

export function useQuietSide(start: QuietSideStart) {
  const lineup = start === "lineup"
  const [all, setAll] = useState(() => firstThreads(start))
  const [botId, setBotId] = useState("hermes")
  const [current, setCurrent] = useState<string>()
  const [place, setPlace] = useState<PlaceId | null>("chat")
  const [roster, setRoster] = useState(start === "roster")

  /** A sample bot stands as its threads do. */
  const live = (bot: Bot): Bot => {
    const threads = all[bot.id]
    if (start === "offline" && bot.id === "hermes") return { ...bot, presence: "offline" }
    if (!threads) return bot
    const some = (state: QuietThread["state"]) => threads.some((t) => t.state === state)
    return { ...bot, presence: some("waiting") ? "waiting" : some("working") ? "busy" : "idle" }
  }
  const bots = BOTS.map(live)
  const bot = live(botById(botId))
  const threads = lineup
    ? SEEDED.flatMap((id) =>
        all[id].map((t) => ({ ...t, id: `${id}/${t.id}`, bot: live(botById(id)) })),
      )
    : (all[botId] ?? [])

  /** Goes to a thread or a place, settling the thread it leaves. */
  const leaveFor = (thread?: string, to: PlaceId | null = null) => {
    if (current !== undefined && current !== thread) {
      const [owner, own] = lineup ? current.split("/") : [botId, current]
      setAll((now) => ({ ...now, [owner]: settled(now[owner] ?? [], own) }))
    }
    setCurrent(thread)
    setPlace(to)
  }
  return {
    bot,
    bots,
    threads,
    lineup,
    away: bot.presence === "offline",
    others: lineup ? [] : needYou(bots, bot.id),
    current,
    place,
    roster,
    setRoster,
    open: (id: string) => leaveFor(id),
    go: (id: PlaceId) => leaveFor(undefined, id),
    start: (words: string) => {
      const owner = lineup ? "hermes" : botId
      leaveFor(lineup ? `${owner}/${words}` : words)
      setAll((now) => ({
        ...now,
        [owner]: [
          { id: words, title: words, state: "read" },
          ...(now[owner] ?? []).filter((t) => t.id !== words),
        ],
      }))
    },
    pick: (next: Bot) => {
      setBotId(next.id)
      setRoster(false)
      setCurrent(undefined)
      setPlace("chat")
    },
  }
}

export type QuietSide = ReturnType<typeof useQuietSide>
