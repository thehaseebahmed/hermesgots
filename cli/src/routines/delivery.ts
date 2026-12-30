import { createHash } from "node:crypto"
import type { ChatDoc, ChatEntry } from "../model/merge.ts"
import { isPlainObject } from "../model/merge.ts"
import { validateSessionId } from "../model/ids.ts"

/**
 * Where a routine's answer goes, as the plugin reads a job's `deliver` (ADR 0276): `gots` or
 * `gots:main` is the bot's main chat, `gots:<chat id>` names one of its chats, and `local` keeps the
 * answer with the routine's runs alone.
 */

/** A ref that means the bot's main chat: the bare channel, or the address older jobs stored. */
const MAIN_REFS = new Set(["", "gots", "main"])

/** The chat half of a `deliver` value, or null for a routine that keeps its answer with its runs. */
export function deliveryRef(deliver: string | undefined): string | null {
  if (deliver === "gots") return ""
  if (deliver?.startsWith("gots:")) return deliver.slice("gots:".length)
  return null
}

/** One chat of the bot's, by its record's id and the session its transcript is written in. */
export interface ChatTarget {
  chatId: string
  session: string
}

const valueOf = (entry: ChatEntry | undefined): Record<string, unknown> | undefined =>
  entry && !entry.deleted && isPlainObject(entry.value) && !("roomMarks" in entry.value)
    ? entry.value
    : undefined

/** The session a record names, where a device gave it one this host can keep a transcript under. */
function sessionOf(entry: ChatEntry | undefined): string | undefined {
  const session = valueOf(entry)?.hermesSessionId
  if (typeof session !== "string" || !session) return undefined
  try {
    return validateSessionId(session)
  } catch {
    return undefined
  }
}

/** A chat a routine may land in: one of the bot's own conversations, never a room or a session's. */
const plainChat = (value: Record<string, unknown>) =>
  !value.room && !value.projectId && !value.canvasId && !value.routine && !value.hidden

const updatedOf = (value: Record<string, unknown>) =>
  typeof value.updatedAt === "number" ? value.updatedAt : 0

/**
 * The chat a ref names in this bot's list. A ref naming no chat lands in Main, because a lost answer
 * is worse than a wrong chat. Main is the record flagged `main`, else the chat the app's own Chat
 * opens when nothing is flagged (`mainChat` in `app-next/src/lib/chats.ts`): the newest plain chat.
 * Null when the bot has no chat at all.
 */
export function chatForRef(chats: ChatDoc, ref: string): ChatTarget | null {
  const named = ref.trim()
  if (named && !MAIN_REFS.has(named)) {
    const byId = sessionOf(chats[named])
    if (byId) return { chatId: named, session: byId }
    for (const [chatId, entry] of Object.entries(chats)) {
      if (sessionOf(entry) === named) return { chatId, session: named }
    }
  }
  let newest: (ChatTarget & { at: number }) | undefined
  for (const [chatId, entry] of Object.entries(chats)) {
    const value = valueOf(entry)
    const session = sessionOf(entry)
    if (!value || !session) continue
    if (value.main === true) return { chatId, session }
    if (!plainChat(value)) continue
    const at = updatedOf(value)
    if (!newest || at > newest.at) newest = { chatId, session, at }
  }
  return newest ? { chatId: newest.chatId, session: newest.session } : null
}

/**
 * The main chat this host makes for a bot with none, so a routine's first answer has somewhere to
 * stand: its session id and record id come from the bot's name, never the clock, so a list wiped
 * clean makes the same one again (the plugin's `own_main`).
 */
export function ownMain(profile: string, now: number): { chatId: string; entry: ChatEntry } {
  const session = `gots-main-${createHash("sha1").update(profile).digest("hex").slice(0, 12)}`
  const safe = profile.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120) || "x"
  return {
    chatId: `main-${safe}-${session}`,
    entry: {
      at: now,
      value: {
        title: "Main",
        hermesSessionId: session,
        createdAt: now,
        updatedAt: now,
        main: true,
      },
    },
  }
}
