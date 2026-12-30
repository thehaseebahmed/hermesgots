/**
 * A bot's day as the redesigned sidebar draws it: what waits on the reader, then one line in time of
 * what finished, what is moving and what comes later. The rules here are pure; the sample days under
 * them are Storybook's, on the board's own Tuesday 15 December at 14:30.
 */
import {
  AudioLinesIcon,
  CodeXmlIcon,
  HistoryIcon,
  MessageCircleIcon,
  TelescopeIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react"

import type { Bot } from "./bots"
import type { PlaceLine } from "./menu-data"
import type { HubPlaceId } from "./places"

export type DayKind = "chat" | "room" | "session" | "routine" | "research" | "meeting"

export const DAY_ICON: Record<DayKind, LucideIcon> = {
  chat: MessageCircleIcon,
  room: UsersIcon,
  session: CodeXmlIcon,
  routine: HistoryIcon,
  research: TelescopeIcon,
  meeting: AudioLinesIcon,
}

/** `news` finished and is unread; `paused` was moving when its host went away. */
export type DayState = "done" | "news" | "failed" | "working" | "paused" | "later"

export interface DayItem {
  id: string
  kind: DayKind
  title: string
  line: string
  /** Minutes since midnight: when it finished, when it started, or when it is due. */
  at: number
  state: DayState
  /** The step it is on, of how many. */
  steps?: { at: number; of: number }
  /** Whose it is, in a list that mixes every bot's. */
  bot?: Bot
}

export type Ask =
  { type: "question"; text: string; choices: string[] } | { type: "approval"; command: string }

/** A thread that stands still until the reader answers. */
export interface Wait {
  id: string
  kind: DayKind
  title: string
  ask: Ask
  at: number
  /** When its prompt runs out, in ms; absent where the host waits without limit. */
  endsAt?: number
  bot?: Bot
}

export interface Pin {
  id: string
  kind: DayKind
  title: string
  bot?: Bot
}

export interface Day {
  waits: Wait[]
  items: DayItem[]
  pins: Pin[]
}

export const NOW = 14 * 60 + 30

/** Minutes since midnight as a clock prints them. */
export const clock = (at: number) =>
  `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`

const byTime = (a: { at: number }, b: { at: number }) => a.at - b.at

/**
 * The line's parts, each in time order. What is finished and read folds away, but for the thread
 * that is open now: a row never leaves from under the finger that opened it.
 */
export function dayLine(items: DayItem[], current?: string) {
  const read = (i: DayItem) => i.state === "done" && i.id !== current
  const of =
    (...states: DayState[]) =>
    (i: DayItem) =>
      states.includes(i.state)
  return {
    folded: items.filter(read).sort(byTime),
    fresh: items.filter((i) => !read(i) && of("done", "news", "failed")(i)).sort(byTime),
    moving: items.filter(of("working", "paused")).sort(byTime),
    later: items.filter(of("later")).sort(byTime),
  }
}

/** The soonest to run out first, then what waits without limit, the longest wait first. */
export const askOrder = (waits: Wait[]) =>
  [...waits].sort((a, b) => (a.endsAt ?? Infinity) - (b.endsAt ?? Infinity) || a.at - b.at)

const CHOICE_MOST = 32
const COMMAND_MOST = 160

/**
 * Whether an ask can be answered from the sidebar: only where all of it can be read there. A command
 * too long to show whole, or a choice that would be cut short, is answered in its thread.
 */
export function answerable(ask: Ask): boolean {
  if (ask.type === "approval")
    return ask.command.length <= COMMAND_MOST && ask.command.split("\n").length <= 4
  return (
    ask.choices.length > 0 &&
    ask.choices.length <= 4 &&
    ask.choices.every((c) => c.length <= CHOICE_MOST)
  )
}

/** Short answers stand side by side. */
export const shortChoices = (choices: string[]) =>
  choices.length <= 3 && choices.every((c) => c.length <= 9)

/** An answer turns its wait into work on the line, saying what was answered. */
export function answered(day: Day, id: string, said: string, now = NOW): Day {
  const wait = day.waits.find((w) => w.id === id)
  if (!wait) return day
  const { ask: _ask, endsAt: _endsAt, ...thread } = wait
  return {
    ...day,
    waits: day.waits.filter((w) => w.id !== id),
    items: [...day.items, { ...thread, at: now, state: "working", line: said }],
  }
}

export const changed = (day: Day, id: string, over: Partial<DayItem>): Day => ({
  ...day,
  items: day.items.map((i) => (i.id === id ? { ...i, ...over } : i)),
})

/**
 * The day as today's plugin can tell it: `runs/live` counts a chat's questions without their words
 * and says nothing of its steps, so a question is answered in its thread and work only turns.
 */
export const knownToday = (day: Day): Day => ({
  ...day,
  waits: day.waits.map((w) =>
    w.ask.type === "question"
      ? { ...w, ask: { type: "question", text: "Awaiting your answer", choices: [] } }
      : w,
  ),
  items: day.items.map((i) => ({ ...i, steps: undefined })),
})

/** The day while the bot's host is away: what was moving stands paused. */
export const awayDay = (day: Day, name: string): Day => ({
  ...day,
  items: day.items.map((i) =>
    i.state === "working"
      ? { ...i, state: "paused", line: `Picks up when ${name} is back` }
      : i.state === "later"
        ? { ...i, line: `Runs if ${name} is back by then` }
        : i,
  ),
})

/** Where the words sit in a title, for the results to draw them bold; undefined when they don't. */
export function matchAt(title: string, query: string): [number, number] | undefined {
  const words = query.trim().toLowerCase()
  if (!words) return
  const text = title.toLowerCase()
  // The start of any word beats the middle of one.
  const starts = [0, ...[...text.matchAll(/\s+/g)].map((m) => m.index + m[0].length)]
  const at = starts.find((s) => text.startsWith(words, s)) ?? text.indexOf(words)
  return at < 0 ? undefined : [at, at + words.length]
}

/** The titles that match, best first: the start of the title, then of a word, then anywhere. */
export function found<T extends { title: string }>(all: T[], query: string, most: number): T[] {
  const rank = (one: T) => {
    const at = matchAt(one.title, query)
    if (!at) return -1
    return at[0] === 0 ? 0 : /\s/.test(one.title[at[0] - 1]) ? 1 : 2
  }
  return all
    .map((one) => ({ one, rank: rank(one) }))
    .filter((r) => r.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, most)
    .map((r) => r.one)
}

/** What the places say that the day can't: the rest of it is a row on the line. */
export const DAY_PLACES: Partial<Record<HubPlaceId, PlaceLine>> = {
  research: { line: "Reading", ring: true },
  shelf: { line: "4 unread", tone: "info", dot: true },
}

const at = (time: string) => {
  const [h, m] = time.split(":").map(Number)
  return h * 60 + m
}

const item = (
  time: string,
  state: DayState,
  kind: DayKind,
  title: string,
  line: string,
  steps?: DayItem["steps"],
): DayItem => ({ id: title, at: at(time), state, kind, title, line, steps })

const MINUTE = 60_000

/** Each sample bot's day. Prompts run out counting from `start`, when the story is drawn. */
export function sampleDay(bot: string, start: number): Day {
  switch (bot) {
    case "hermes":
      return {
        waits: [
          {
            id: "Heat pump quotes",
            kind: "chat",
            title: "Heat pump quotes",
            at: at("14:12"),
            endsAt: start + 24.5 * MINUTE,
            ask: {
              type: "question",
              text: "Which installer visits first?",
              choices: [
                "Nordvent, Thursday 9:00",
                "Klimahaus, Friday 14:00",
                "Whoever is cheapest",
              ],
            },
          },
          {
            id: "Clean up old packages",
            kind: "chat",
            title: "Clean up old packages",
            at: at("12:54"),
            ask: { type: "approval", command: "rm -rf node_modules" },
          },
        ],
        items: [
          item("07:00", "done", "routine", "Morning brief", "Sent to Chat"),
          item("10:20", "done", "chat", "Old invoice", "Sent to accounts"),
          item("11:55", "done", "chat", "Clear the downloads folder", "Freed 4 GB"),
          item("12:40", "done", "chat", "Kitchen tap drip", "Plumber comes Thursday"),
          item("13:10", "done", "session", "Renew the domain", "Paid until 2028"),
          item("13:36", "news", "session", "Calendar sync", "Ready to merge"),
          item("14:00", "failed", "routine", "Flight prices", "Connection refused"),
          item("14:06", "working", "chat", "Fix the router’s DNS", "Testing the resolver", {
            at: 3,
            of: 5,
          }),
          item("14:24", "working", "session", "Smoother drawer in Gots", "Checks running"),
          item("19:30", "later", "routine", "Bin day reminder", "Every Tuesday"),
          item("21:00", "later", "routine", "Plan tomorrow", "Every day"),
        ],
        pins: [
          { id: "Thermostat schedule", kind: "chat", title: "Thermostat schedule" },
          { id: "Holiday packing list", kind: "chat", title: "Holiday packing list" },
        ],
      }
    case "scout":
      return {
        waits: [
          {
            id: "Weekend in Porto",
            kind: "chat",
            title: "Weekend in Porto",
            at: at("14:20"),
            endsAt: start + 90.5 * MINUTE,
            ask: {
              type: "question",
              text: "Where would you like to stay?",
              choices: ["Hotel", "Flat", "Either"],
            },
          },
        ],
        items: [
          item("09:15", "done", "chat", "Gym plan for January", "Three days a week"),
          item("14:02", "working", "research", "Quiet dishwashers", "Reading 12 of 18 sources", {
            at: 2,
            of: 3,
          }),
          item("18:00", "later", "routine", "Concert tickets", "Every weekday"),
        ],
        pins: [],
      }
    case "chef":
      return {
        waits: [
          {
            id: "Saturday plans",
            kind: "room",
            title: "Saturday plans",
            at: at("13:36"),
            ask: {
              type: "question",
              text: "Which evening suits everyone?",
              choices: ["Friday", "Saturday", "Sunday"],
            },
          },
        ],
        items: [
          item("13:20", "news", "chat", "Shopping for Friday", "The list is ready"),
          item("17:30", "later", "routine", "Start the bread", "Every Tuesday"),
        ],
        pins: [],
      }
    case "courier":
      return {
        waits: [],
        items: [
          item("12:05", "done", "chat", "Where is the parcel", "Left with the neighbour"),
          item("16:00", "later", "routine", "Collect the returns", "Today only"),
        ],
        pins: [],
      }
    default:
      return { waits: [], items: [], pins: [] }
  }
}

/** Every bot's day as one, each row knowing whose it is. */
export function joinedDay(days: { bot: Bot; day: Day }[]): Day {
  const own = <T extends { id: string }>(bot: Bot, all: T[]) =>
    all.map((one) => ({ ...one, id: `${bot.id}/${one.id}`, bot }))
  return {
    waits: days.flatMap(({ bot, day }) => own(bot, day.waits)),
    items: days.flatMap(({ bot, day }) => own(bot, day.items)),
    pins: days.flatMap(({ bot, day }) => own(bot, day.pins)),
  }
}
