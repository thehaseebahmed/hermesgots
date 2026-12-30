/**
 * A bot's threads, read from its chats on this device and what its host says of their runs: its side
 * chats, the rooms it sits in and its coding sessions. Main is the bot's Chat, and the chats the app
 * keeps for itself (a canvas's, a routine's, the plugin's hidden ones) are no thread.
 */
import type { Thread } from "@/components/threads-data"
import type { Conversation } from "@/lib/db"
import { NEW_CHAT_TITLE } from "@/lib/chats"
import { ranOutOf, unreadOf } from "@/lib/attention"
import { daysBefore } from "@/lib/days"
import { reasonText, type LiveRuns } from "@/lib/live-runs"
import { jobWords } from "@/lib/words"
import { RAN_OUT_TEXT } from "@/lib/wait-text"
import { isArchived, isThread, kindOf } from "@/lib/thread-facts"
import { dateWords, timeWords } from "./format.ts"

export { isArchived, isThread, kindOf }

/** The most threads the app pins, across every bot. */
export const PIN_LIMIT = 5
export const PIN_FULL = "Five pins is the most the app holds. Unpin one to make room."

/**
 * The title a row shows: the reader's, else Hermes's, else a placeholder. Hermes's title
 * is written onto the synced `title`; `hermesTitle` is the local field an older build kept, read
 * here so a row already drawn with it keeps its name until the next pass lands it.
 */
export function titleOf(chat: Conversation) {
  if (chat.titleEdited || chat.title !== NEW_CHAT_TITLE) return chat.title || NEW_CHAT_TITLE
  return (chat.hermesTitle as string | undefined) || NEW_CHAT_TITLE
}

/** When, as a row prints it: the time today, Yesterday, the weekday this week, else the date. */
export function whenOf(at: number, now: number) {
  const day = daysBefore(at, now)
  const date = new Date(at)
  if (day === 0) return timeWords(date, undefined, { hour: "numeric", minute: "2-digit" })
  if (day === 1) return "Yesterday"
  if (day < 7) return dateWords(date, undefined, { weekday: "short" })
  return dateWords(date, undefined, { day: "numeric", month: "short" })
}

/** The date group a row sits in: Today, Yesterday, This week, This month, then the month's name. */
export function groupOf(at: number, now: number) {
  const day = daysBefore(at, now)
  if (day === 0) return "Today"
  if (day === 1) return "Yesterday"
  if (day < 7) return "This week"
  const date = new Date(at)
  const today = new Date(now)
  if (date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear())
    return "This month"
  return dateWords(date, undefined, {
    month: "long",
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  })
}

/** Who sits in a room, by the names its roster gives them. */
function membersOf(chat: Conversation) {
  const room = chat.room as { members?: { displayName?: string; handle?: string }[] } | undefined
  return (room?.members ?? [])
    .map((member) => member.displayName || member.handle)
    .filter((name): name is string => Boolean(name))
}

/** What a chat's row says of the prompt it waits on, or the one that ran out before it was opened. */
export function waitOf(
  chat: Conversation,
  runs: LiveRuns,
): Pick<Thread, "reason" | "project" | "endsAt" | "ranOut"> | undefined {
  const session = chat.hermesSessionId
  const wait =
    runs.waiting[session] ??
    (runs.approval.has(session) ? { kind: "approval" as const } : undefined)
  if (wait) return { reason: reasonText(wait), project: wait.project, endsAt: wait.endsAt }
  const out = ranOutOf(chat, runs)
  return out && { reason: RAN_OUT_TEXT[out.kind], ranOut: out.kind }
}

/** One chat as its row draws it. */
export function threadOf(chat: Conversation, runs: LiveRuns, now: number): Thread {
  const session = chat.hermesSessionId
  const kind = kindOf(chat)
  const wait = waitOf(chat, runs)
  const helpers = runs.subagents[session] ?? 0
  const waking = runs.waking[session] ?? 0
  const jobs = runs.jobs[session]?.length ?? 0
  const resolved = kind === "session" && Boolean(chat.resolvedAt)
  const archived = isArchived(chat)
  const closedAt = resolved
    ? (chat.resolvedAt as number)
    : archived
      ? ((chat.archivedAt as number | undefined) ?? (chat.discardedAt as number | undefined))
      : undefined
  const state: Thread["state"] = resolved
    ? "resolved"
    : wait
      ? "waiting"
      : runs.running.has(session) || helpers > 0 || waking > 0 || jobs > 0
        ? "working"
        : undefined
  const line =
    state === "working"
      ? helpers > 0
        ? `${helpers} ${helpers === 1 ? "sub-agent" : "sub-agents"} at work`
        : jobs > 0 && !runs.running.has(session) && waking === 0
          ? jobWords(jobs)
          : "Working"
      : (chat.lastLine as string | undefined) || ""
  return {
    id: chat.id,
    kind,
    title: titleOf(chat),
    line,
    when: whenOf(chat.updatedAt, now),
    day: daysBefore(chat.updatedAt, now),
    closedDay: closedAt === undefined ? undefined : daysBefore(closedAt, now),
    closedAt,
    group: groupOf(chat.updatedAt, now),
    state,
    ...wait,
    members: kind === "room" ? membersOf(chat) : undefined,
    unread: unreadOf(chat, runs),
    pinned: Boolean(chat.pinned),
    muted: Boolean(chat.muted),
    archived,
  }
}

/** A bot's threads, newest first, as rows. */
export function threadsOf(chats: Conversation[], runs: LiveRuns, now = Date.now()): Thread[] {
  return chats
    .filter(isThread)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((chat) => threadOf(chat, runs, now))
}
