/**
 * What the quiet sidebar lists: threads by title, those that need the reader first. The rules are
 * pure; the sample threads under them are Storybook's.
 */
import type { Bot } from "./bots"

/** `news` finished and is unread; `paused` was working when its host went away. */
export type ThreadState = "waiting" | "failed" | "working" | "paused" | "news" | "read"

export interface QuietThread {
  id: string
  title: string
  state: ThreadState
  pinned?: boolean
  /** Whose it is, in the list that mixes every bot's. */
  bot?: Bot
}

/** What a mark says in words: a row's tooltip, and what a screen reader hears after its title. */
export const STATE_WORDS: Partial<Record<ThreadState, string>> = {
  waiting: "Needs you",
  failed: "Failed",
  working: "Working",
  paused: "Paused",
  news: "New",
}

/** The list stops here, unless more than this is live. */
export const LIST_MOST = 9
/** However much is live, this many of the others stay in reach. */
const REST_LEAST = 3

const LIVE: ThreadState[] = ["waiting", "failed", "working", "paused"]

/**
 * The list in two runs: what is live, those that need the reader first, then the others, unread
 * and pinned first. Each run keeps the order it was given, newest first. `more` says some were left out.
 */
export function quietList(threads: QuietThread[], current?: string) {
  const live = LIVE.flatMap((state) => threads.filter((t) => t.state === state))
  const others = threads.filter((t) => !LIVE.includes(t.state))
  const run = (t: QuietThread) => (t.state === "news" ? 0 : t.pinned ? 1 : 2)
  const ordered = [0, 1, 2].flatMap((n) => others.filter((t) => run(t) === n))
  const room = Math.max(REST_LEAST, LIST_MOST - live.length)
  // The open thread is always in the list, however old it is.
  const rest = ordered.filter((t, i) => i < room || t.id === current)
  return { live, rest, more: rest.length < ordered.length }
}

/** Leaving a thread settles its news; while it is open it keeps its place in the list. */
export const settled = (threads: QuietThread[], id?: string): QuietThread[] =>
  threads.map((t) =>
    t.id === id && (t.state === "news" || t.state === "failed") ? { ...t, state: "read" } : t,
  )

/** The titles that hold the words, best first: at the title's start, a word's start, then anywhere. */
export function found<T extends { title: string }>(all: T[], query: string, most: number): T[] {
  const words = query.trim().toLowerCase()
  if (!words) return []
  const rank = ({ title }: T) => {
    const text = title.toLowerCase()
    if (text.startsWith(words)) return 0
    if (text.includes(` ${words}`)) return 1
    return text.includes(words) ? 2 : 3
  }
  return all
    .map((one) => ({ one, rank: rank(one) }))
    .filter((r) => r.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, most)
    .map((r) => r.one)
}

const thread = (title: string, state: ThreadState = "read", pinned?: boolean): QuietThread => ({
  id: title,
  title,
  state,
  pinned,
})

/** Each sample bot's threads, newest first. */
export const SAMPLE_THREADS: Record<string, QuietThread[]> = {
  hermes: [
    thread("Smoother drawer in Gots", "working"),
    thread("Heat pump quotes", "waiting"),
    thread("Fix the router’s DNS", "working"),
    thread("Calendar sync", "news"),
    thread("Kitchen tap drip"),
    thread("Renew the domain"),
    thread("Clear the downloads folder"),
    thread("Old invoice"),
    thread("Thermostat schedule", "read", true),
    thread("Holiday packing list"),
    thread("Router for the attic"),
  ],
  scout: [
    thread("Weekend in Porto", "waiting"),
    thread("Quiet dishwashers", "working"),
    thread("Gym plan for January"),
    thread("Concert tickets"),
  ],
  chef: [thread("Shopping for Friday", "news"), thread("Saturday plans"), thread("Sourdough")],
  courier: [thread("Where is the parcel"), thread("Collect the returns")],
}

/** A bad day: more is live than the list usually holds. */
export const BUSY_THREADS: QuietThread[] = [
  thread("Flight prices", "failed"),
  thread("Clean up old packages", "waiting"),
  thread("Tax return for 2025", "working"),
  ...SAMPLE_THREADS.hermes,
  thread("Backup of the photo folder", "failed"),
]
