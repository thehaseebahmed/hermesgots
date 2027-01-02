/**
 * What a bot's threads, code sessions and live runs say the reader has not seen: unread runs that
 * ended (the dot's rule), counted by kind, and the presence a bot's own runs give it for the face
 * and Roster. Pure and import-free but for types and `thread-facts.ts`, so
 * `scripts/test-attention.mjs` runs it as a unit rule.
 */
import type { Conversation } from "./db.ts"
import type { LiveRuns } from "./live-runs.ts"
import { isArchived, isThread, kindOf } from "./thread-facts.ts"

export type Presence = "idle" | "busy" | "waiting" | "stuck" | "offline"

export interface News {
  /** Non-archived side chats and rooms whose last run ended unread. */
  threads: number
  /** Coding sessions, neither archived nor resolved, whose last run ended unread. */
  code: number
  /** Every unread row: side chats, rooms and coding sessions. */
  unread: number
}

/** Whether a chat's last run ended past its read point, as a thread row's dot reads it. */
export function unreadOf(chat: Conversation, runs: Pick<LiveRuns, "ended">): boolean {
  const ended = runs.ended[chat.hermesSessionId] ?? 0
  const readAt = typeof chat.readAt === "number" ? chat.readAt : 0
  return ended > readAt && ended > chat.createdAt
}

/**
 * The prompt nobody answered in time that this chat hasn't been opened since, unless it waits on a
 * newer one.
 */
export function ranOutOf(chat: Conversation, runs: Pick<LiveRuns, "ranOut" | "waiting">) {
  const session = chat.hermesSessionId
  const out = runs.ranOut[session]
  const readAt = typeof chat.readAt === "number" ? chat.readAt : 0
  return out && !runs.waiting[session] && out.at > readAt ? out : undefined
}

/**
 * How many rows of one bot hold unread finished runs. Archived chats, the bot's own Main and the
 * records the app keeps for itself are left out, as the sidebar leaves them out. So is a resolved
 * session, whose run can end after the reader has closed it: only its row's dot says so.
 */
export function newsOf(chats: Conversation[], runs: Pick<LiveRuns, "ended">): News {
  let threads = 0
  let code = 0
  let unread = 0
  for (const chat of chats) {
    if (!isThread(chat) || isArchived(chat) || chat.resolvedAt) continue
    if (!unreadOf(chat, runs)) continue
    unread += 1
    if (kindOf(chat) === "session") code += 1
    else threads += 1
  }
  return { threads, code, unread }
}

/**
 * A bot's presence from its live runs: an offline host stays offline, a wait outranks work in
 * flight, and a bot whose host answers no run is ready (or keeps the stuck state its host gave it).
 */
export function livePresence(base: Presence, runs: LiveRuns | undefined): Presence {
  if (base === "offline" || !runs) return base
  if (Object.keys(runs.waiting).length > 0 || runs.approval.size > 0) return "waiting"
  const busy =
    runs.running.size > 0 ||
    Object.values(runs.subagents).some((n) => n > 0) ||
    Object.values(runs.waking).some((n) => n > 0)
  if (busy) return "busy"
  return base === "stuck" ? "stuck" : "idle"
}
