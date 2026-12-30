/**
 * What the redesigned sidebar holds in Storybook: every sample bot's day, the bot and the page that
 * are open, and what an answer, a Done or a new thread does to them. The rail, the sidebar and the
 * phone's menu all draw this one state, so a resize never loses an answer.
 */
import { useState } from "react"

import { BOTS, botById, needYou, type Bot } from "./bots"
import type { PlaceId } from "./places"
import {
  answered,
  awayDay,
  changed,
  joinedDay,
  knownToday,
  NOW,
  sampleDay,
  type Day,
} from "./side-day-data"
import { useDayPlaces } from "./side-day-places"

export type SideDayStart =
  | "day"
  | "approve"
  | "earlier"
  | "places"
  | "edit"
  | "find"
  | "roster"
  | "peek"
  | "quiet"
  | "lineup"
  | "offline"
  | "empty"

const SEEDED = ["hermes", "scout", "chef", "courier"]
const MINUTE = 60_000
/** The moments that wait on the plugin for a question's words and a thread's steps. */
const NEEDS_PLUGIN: SideDayStart[] = ["day", "peek", "lineup"]

function firstDays(start: SideDayStart): Record<string, Day> {
  const now = Date.now()
  const days = Object.fromEntries(
    SEEDED.map((id) => {
      const day = sampleDay(id, now)
      return [id, NEEDS_PLUGIN.includes(start) ? day : knownToday(day)]
    }),
  )
  const { hermes } = days
  if (start === "approve")
    hermes.waits = hermes.waits.map((w) =>
      w.ask.type === "approval" ? { ...w, endsAt: now + 4.5 * MINUTE } : w,
    )
  if (start === "quiet") {
    hermes.waits = []
    hermes.items = hermes.items.filter((i) => i.state === "done" || i.state === "later")
  }
  if (start === "empty") days.hermes = { waits: [], items: [], pins: [] }
  if (start === "offline") days.hermes = awayDay(hermes, "Hermes")
  return days
}

export function useSideDay(start: SideDayStart) {
  const lineup = start === "lineup"
  const offline = start === "offline"
  const [days, setDays] = useState(() => firstDays(start))
  const [botId, setBotId] = useState("hermes")
  const [current, setCurrent] = useState<string>()
  const [place, setPlace] = useState<PlaceId | null>("chat")
  const [fresh, setFresh] = useState<string>()
  const [roster, setRoster] = useState(start === "roster")
  const places = useDayPlaces(
    start === "places" ? "more" : start === "edit" ? "edit" : undefined,
    lineup ? "Bots" : undefined,
  )

  /** A sample bot stands as its day does, so an answered one stops asking everywhere. */
  const live = (bot: Bot): Bot => {
    const day = days[bot.id]
    if (offline && bot.id === "hermes") return { ...bot, presence: "offline" }
    if (!day) return bot
    const working = day.items.some((i) => i.state === "working")
    return { ...bot, presence: day.waits.length ? "waiting" : working ? "busy" : "idle" }
  }
  const bots = BOTS.map(live)
  const bot = live(botById(botId))
  const day = lineup
    ? joinedDay(SEEDED.map((id) => ({ bot: botById(id), day: days[id] })))
    : (days[botId] ?? sampleDay(botId, 0))

  /** Lineup's ids carry their bot, so a change finds the day it belongs to. */
  const change = (id: string, next: (day: Day, id: string) => Day) => {
    const [owner, own] = lineup
      ? [id.slice(0, id.indexOf("/")), id.slice(id.indexOf("/") + 1)]
      : [botId, id]
    setDays((all) => ({ ...all, [owner]: next(all[owner] ?? sampleDay(owner, 0), own) }))
  }
  return {
    bot,
    bots,
    day,
    lineup,
    /** The bot's name while its host is away. */
    away: bot.presence === "offline" ? bot.name : undefined,
    others: lineup ? [] : needYou(bots, bot.id),
    current,
    place,
    places,
    fresh,
    roster,
    setRoster,
    open: (id: string) => {
      setCurrent(id)
      setPlace(null)
      change(id, (d, own) =>
        d.items.some((i) => i.id === own && i.state === "news")
          ? changed(d, own, { state: "done" })
          : d,
      )
    },
    go: (id: PlaceId) => {
      setPlace(id)
      setCurrent(undefined)
    },
    answer: (id: string, line: string) => {
      change(id, (d, own) => answered(d, own, line))
      setFresh(id)
    },
    done: (id: string) => {
      change(id, (d, own) => changed(d, own, { state: "done" }))
      return () => change(id, (d, own) => changed(d, own, { state: "news" }))
    },
    start: (words: string, kind: "chat" | "session") => {
      const id = lineup ? `hermes/${words}` : words
      change(id, (d, own) => ({
        ...d,
        items: [
          ...d.items.filter((i) => i.id !== own),
          { id: own, kind, title: words, line: "Starting", at: NOW, state: "working" },
        ],
      }))
      setFresh(id)
      setCurrent(id)
      setPlace(null)
    },
    pick: (next: Bot) => {
      setBotId(next.id)
      setRoster(false)
      setCurrent(undefined)
      setPlace("chat")
    },
  }
}

export type SideDay = ReturnType<typeof useSideDay>
