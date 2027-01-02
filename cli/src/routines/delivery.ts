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

/**
 * The chat a ref names in this bot's list. A ref naming no chat lands in Main, because a lost answer
 * is worse than a wrong chat. Main is the record flagged `main` — the chat the app's own Chat opens
 * too (`mainChat` in `app/src/lib/chats.ts`) — and null when nothing is flagged, so the caller mints
 * the host's own Main (`withMain`).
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
  for (const [chatId, entry] of Object.entries(chats)) {
    const value = valueOf(entry)
    const session = sessionOf(entry)
    if (!value || !session) continue
    if (value.main === true) return { chatId, session }
  }
  return null
}

const digestOf = (text: string) => createHash("sha1").update(text).digest("hex").slice(0, 12)

const mainIdOf = (profile: string, session: string) =>
  `main-${profile.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120) || "x"}-${session}`

/**
 * The main chat this host makes for a bot with none. Its ids come from the host's address and the
 * bot's name, never the clock, so a list wiped clean makes the same one again (the plugin's
 * `own_main`), and two hosts with a profile of one name make two: the app keys every bot's chats in
 * one table and keeps a record with the first bot that brought it.
 */
function ownMain(
  hostUrl: string,
  profile: string,
  now: number,
): { chatId: string; session: string; value: Record<string, unknown> } {
  const session = `gots-main-${digestOf(`${hostUrl}:${profile}`)}`
  return {
    chatId: mainIdOf(profile, session),
    session,
    value: { title: "Main", hermesSessionId: session, createdAt: now, updatedAt: now },
  }
}

/** The id v0.1.0-beta gave a Main it made: the profile's name alone, so every host's was the same. */
const sharedMainId = (profile: string) => mainIdOf(profile, `gots-main-${digestOf(profile)}`)

/**
 * The list with the bot's Main in it: as it came when one is flagged, else with the host's own
 * (`ownMain`). A record of that Main which was removed or lost its flag is dated past that change, so
 * every device's merge takes it back. A Main under the id every host shared moves to this host's own,
 * keeping its session and so its words.
 */
export function withMain(hostUrl: string, profile: string, chats: ChatDoc, now: number): ChatDoc {
  const flagged = chatForRef(chats, "main")
  const shared = sharedMainId(profile)
  if (flagged && flagged.chatId !== shared) return chats
  const { chatId, session, value } = ownMain(hostUrl, profile, now)
  if (flagged) {
    const was = chats[shared]
    const at = Math.max(was.at + 1, now)
    return { ...chats, [shared]: { at, deleted: true }, [chatId]: { at, value: was.value } }
  }
  const held = chats[chatId]
  return {
    ...chats,
    [chatId]: {
      at: held ? Math.max(held.at + 1, now) : now,
      value: { ...value, ...valueOf(held), hermesSessionId: session, main: true },
    },
  }
}
