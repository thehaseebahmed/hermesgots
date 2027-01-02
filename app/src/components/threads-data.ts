/**
 * Hermes's threads on Tuesday 15 December at 14:30: every kind the app already lists in a bot's
 * Threads tab today (its side chats, the rooms it sits in, its open coding sessions), with the waits
 * worded as the app words them.
 */
import { CodeXmlIcon, MessageCircleIcon, UsersIcon } from "lucide-react"

import type { Bot } from "./bots"

export type ThreadKind = "chat" | "room" | "session"
/** Each kind of thread's mark, wherever a row of one is drawn. */
export const KIND_ICON: Record<ThreadKind, typeof MessageCircleIcon> = {
  chat: MessageCircleIcon,
  room: UsersIcon,
  session: CodeXmlIcon,
}

export type ThreadState = "waiting" | "working" | "ready" | "resolved" | "readonly"

export interface LaterRow {
  id: string
  title: string
  time: string
  line: string
  /** Whose routine it is, in a list that mixes every bot's. */
  bot?: Bot
}

/** The most Done rows either list draws before Show more. */
export const DONE_SHOWN = 5

export interface Thread {
  id: string
  kind: ThreadKind
  title: string
  line: string
  /** When, as the row prints it. */
  when: string
  /** Days before today: 0 is today. */
  day: number
  /** Days before today a resolved or archived thread was closed: 0 is today. */
  closedDay?: number
  /** When the thread was resolved or archived, in ms. */
  closedAt?: number
  /** The date group a real row sits in; the mock reads `dateGroup(day)`. */
  group?: string
  state?: ThreadState
  /** The app's own wait text, shown in the line's place while the thread waits on you. */
  reason?: string
  /** Why a coding session needs you, drawn after its project: red where something failed, else blue. */
  need?: { project: string; words: string; failed: boolean }
  /** When the prompt it waits on runs out, in ms; absent where the host waits without limit. */
  endsAt?: number
  /** The prompt it waited on ran out unanswered: a command was blocked, or the bot chose for itself. */
  ranOut?: "question" | "approval"
  project?: string
  pr?: string
  members?: string[]
  /** Whose thread it is, in a list that mixes every bot's: its face takes the kind's mark's place. */
  bot?: Bot
  /** A real room's members as faces; the mock's `members` are bot ids. */
  faces?: Bot[]
  unread?: boolean
  pinned?: boolean
  muted?: boolean
  archived?: boolean
}

export const THREADS: Thread[] = [
  {
    id: "login",
    kind: "session",
    title: "Fix the login bug",
    line: "Ready to open the pull request. Two questions first.",
    when: "14:18",
    day: 0,
    state: "waiting",
    reason: "2 questions to answer",
    project: "hermesgots",
    unread: true,
  },
  {
    id: "sat",
    kind: "room",
    title: "Saturday plans",
    line: "Chef asked you which evening suits.",
    when: "13:36",
    day: 0,
    state: "waiting",
    reason: "Chef is asking you",
    members: ["hermes", "chef"],
    unread: true,
  },
  {
    id: "pkgs",
    kind: "chat",
    title: "Clean up old packages",
    line: "I need your OK for one command.",
    when: "12:54",
    day: 0,
    state: "waiting",
    reason: "Approve rm -rf node_modules",
    unread: true,
  },
  {
    id: "photo",
    kind: "chat",
    title: "Photo backup speed",
    line: "Running bash",
    when: "14:24",
    day: 0,
    state: "working",
  },
  {
    id: "heat",
    kind: "chat",
    title: "Heat pump quotes",
    line: "2 sub-agents at work",
    when: "14:06",
    day: 0,
    state: "working",
  },
  {
    id: "cal",
    kind: "session",
    title: "Calendar sync",
    line: "The pull request is green and its checks passed.",
    when: "11:12",
    day: 0,
    state: "ready",
    project: "hermesgots",
    pr: "#42 · Checks passed",
    unread: true,
  },
  {
    id: "therm",
    kind: "chat",
    title: "Thermostat schedule",
    line: "Set to 18° from 22:00. I’ll check it in the morning.",
    when: "09:42",
    day: 0,
    unread: true,
    pinned: true,
  },
  {
    id: "tidy",
    kind: "session",
    title: "Tidy the changelog",
    line: "Resolved once the checks passed.",
    when: "13:50",
    day: 0,
    closedDay: 0,
    closedAt: Date.now() - 40 * 60_000,
    state: "resolved",
    project: "hermesgots",
  },
  {
    id: "gym",
    kind: "chat",
    title: "Gym membership",
    line: "Cancelled the renewal.",
    when: "13:40",
    day: 0,
    closedDay: 0,
    closedAt: Date.now() - 50 * 60_000,
    archived: true,
  },
  {
    id: "renew",
    kind: "session",
    title: "Renew the domain",
    line: "Resolved after the payment went through.",
    when: "13:10",
    day: 0,
    closedDay: 0,
    closedAt: Date.now() - 80 * 60_000,
    state: "resolved",
    project: "hermesgots",
  },
  {
    id: "leak",
    kind: "chat",
    title: "Kitchen tap drip",
    line: "Booked the plumber for Thursday.",
    when: "12:40",
    day: 0,
    closedDay: 0,
    closedAt: Date.now() - 110 * 60_000,
    archived: true,
  },
  {
    id: "cleanup",
    kind: "chat",
    title: "Clear the downloads folder",
    line: "Freed 4 GB.",
    when: "11:55",
    day: 0,
    closedDay: 0,
    closedAt: Date.now() - 155 * 60_000,
    archived: true,
  },
  {
    id: "invoice",
    kind: "chat",
    title: "Old invoice",
    line: "Sent to accounts on Monday.",
    when: "10:20",
    day: 0,
    closedDay: 0,
    closedAt: Date.now() - 250 * 60_000,
    archived: true,
  },
  {
    id: "dent",
    kind: "chat",
    title: "Letter from the dentist",
    line: "It’s a reminder for the 22nd at 10:15.",
    when: "08:06",
    day: 0,
  },
  {
    id: "pack",
    kind: "chat",
    title: "Holiday packing list",
    line: "Added chargers and the kids’ passports.",
    when: "Yesterday",
    day: 1,
    pinned: true,
  },
  {
    id: "car",
    kind: "chat",
    title: "Car insurance renewal",
    line: "The cheaper quote leaves out breakdown cover.",
    when: "Yesterday",
    day: 1,
  },
  {
    id: "school",
    kind: "chat",
    title: "School forms",
    line: "All three forms are filled in and saved.",
    when: "Yesterday",
    day: 1,
    muted: true,
  },
  {
    id: "garage",
    kind: "room",
    title: "Car service",
    line: "Garage: Booked for Saturday at 9:00.",
    when: "Fri",
    day: 4,
    members: ["hermes", "garage"],
  },
  {
    id: "router",
    kind: "session",
    title: "Router firmware check",
    line: "Nothing to update. Closed with no changes.",
    when: "Thu",
    day: 5,
    project: "homelab",
  },
  {
    id: "budget",
    kind: "chat",
    title: "December budget",
    line: "You’re 40 under for food so far.",
    when: "6 Dec",
    day: 9,
  },
  {
    id: "gift",
    kind: "chat",
    title: "Gift ideas for Mum",
    line: "Three ideas under 50, all in stock.",
    when: "3 Dec",
    day: 12,
  },
  {
    id: "bike",
    kind: "chat",
    title: "Bike repair",
    line: "The shop says the chain is fine.",
    when: "15 Nov",
    day: 30,
  },
  {
    id: "flat",
    kind: "chat",
    title: "Old flat move",
    line: "Everything is booked.",
    when: "16 Oct",
    day: 60,
    archived: true,
  },
  {
    id: "visa",
    kind: "chat",
    title: "Visa photos",
    line: "The sizes are right.",
    when: "26 Sep",
    day: 80,
    archived: true,
  },
]

/** What the bot's host has scheduled for later today: its routines' next runs. */
export const LATER_TODAY: LaterRow[] = [
  { id: "bin", title: "Bin day reminder", time: "19:30", line: "Every Tuesday" },
  { id: "plan", title: "Plan tomorrow", time: "21:00", line: "Every day" },
  { id: "backup", title: "Backup check", time: "22:00", line: "On the 15th of each month" },
]

/** Today's threads as the Today view counts them, so the profile's Right now tiles agree with it. */
export function todayCounts(rows: Thread[] = THREADS, later: LaterRow[] = LATER_TODAY) {
  const live = rows.filter((r) => !r.archived)
  return {
    waiting: live.filter((r) => r.state === "waiting").length,
    working: live.filter((r) => r.state === "working").length,
    later: later.length,
  }
}

/** How tall a `ThreadRow` stands, in px: a third line, its project or pull request, adds to it. */
export const threadRowHeight = (t: Pick<Thread, "project" | "pr">) => (t.project || t.pr ? 76 : 64)

/** The app's own date groups, Today to the month's name. */
export function dateGroup(day: number): string {
  if (day === 0) return "Today"
  if (day === 1) return "Yesterday"
  if (day < 7) return "This week"
  if (day < 15) return "This month"
  return day < 46 ? "November" : day < 76 ? "October" : "September"
}

/** The pills on All: the chat list's, without the rooms and code pills. */
export const PILLS = ["All", "Unread", "Archived", "Chats"] as const
export type Pill = (typeof PILLS)[number]

export function pillFilter(pill: Pill) {
  return (t: Thread) => {
    // A resolved session leaves every pill, as today; Code's Resolved view is where it lives.
    if (t.state === "resolved") return false
    if (pill === "Archived") return !!t.archived
    if (t.archived) return false
    if (pill === "Unread") return !!t.unread
    if (pill === "Chats") return t.kind === "chat"
    return true
  }
}

/** Needs you's order: the soonest to run out, then what waits without limit, then what ran out. */
const urgency = (r: Thread) => (r.ranOut ? Infinity : (r.endsAt ?? Number.MAX_SAFE_INTEGER))

/** Whether a row is archived or resolved: it keeps its dot, and no badge counts it. */
export const isClosed = (r: Thread) => Boolean(r.archived) || r.state === "resolved"

/**
 * Today's groups, as both the Threads list and the sidebar draw them: what waits on you, what is
 * working, today's live finished rows unread first, and what was resolved or archived today.
 * Closed rows are in Done only on the day they closed, and in none of the live groups.
 */
export function todayGroups(rows: Thread[]) {
  const live = rows.filter((r) => !isClosed(r))
  const need = live
    .filter((r) => r.state === "waiting")
    .sort((a, b) => (urgency(a) === urgency(b) ? 0 : urgency(a) - urgency(b)))
  const working = live.filter((r) => r.state === "working")
  const idle = live
    .filter((r) => r.day === 0 && r.state !== "waiting" && r.state !== "working")
    .sort((a, b) => Number(!!b.unread) - Number(!!a.unread))
  const done = rows
    .filter((r) => isClosed(r) && r.closedDay === 0)
    .sort(
      (a, b) =>
        (b.closedAt ?? 0) - (a.closedAt ?? 0) || Number(!!b.unread) - Number(!!a.unread),
    )
  return { live, need, working, idle, done }
}

