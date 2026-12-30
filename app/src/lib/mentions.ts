/**
 * What an `@` menu may offer, combining two halves:
 *
 * 1. Device-local rows (live query, no network): the titled sessions of the bot the message is
 *    going to, and the other enabled bots sharing its `hostId`. A session with no title has no
 *    name to put in the sentence, a canvas's session belongs to its canvas, and naming the chat
 *    you are already in says nothing — all three are left out. The newest eight rows fill the room
 *    above a phone's keyboard.
 * 2. Host-reported remote agents (`useBotAgents`, cached in `hostCache` and refreshed at most once
 *    per `FOLLOW_UP_MS`): cross-host Hermes peers, A2A agents, and configured external agents.
 */
import { useMemo } from "react"
import { useLiveQuery } from "dexie-react-hooks"

import { useBotAgents } from "./agent-roster"
import { conversationsOf, db, NEW_CHAT_TITLE, type Profile } from "./db"
import type { AgentRosterItem } from "./hermes"
import { mentionName } from "./mention"
import type { Mention } from "./mention-marker"
import { quietly } from "./report"

/** How many rows an unfiltered menu draws: what fits the room above a phone's keyboard. */
export const MENU_ROWS = 8

/** One row the menu draws: what a pick writes, and the one line under it saying what it is. */
export interface MentionRow extends Mention {
  /** `Session`, `Bot`, `Peer`, `A2A`, or `External` (with optional host/transport). */
  line: string
}

function rosterLine(agent: AgentRosterItem): string {
  if (agent.kind === "peer") return agent.host ? `Peer · ${agent.host}` : "Peer"
  if (agent.kind === "a2a") return agent.host ? `A2A · ${agent.host}` : "A2A"
  return agent.transport ? `External · ${agent.transport}` : "External"
}

/**
 * The rows an `@` menu offers: this bot's titled sessions and same-host bots from the device DB,
 * plus cross-host Hermes peers, A2A agents, and external agents reported by the bot's host plugin.
 */
export function useMentionRows(
  bot: Profile | undefined,
  here: string | undefined,
  open: boolean,
): MentionRow[] {
  const id = bot?.id
  const host = bot?.hostId
  const local = useLiveQuery(async () => {
    if (!open || !id) return []
    const [sessions, bots] = await Promise.all([sessionsOf(id, here), botsOf(id, host)])
    return [...sessions, ...bots]
  }, [id, host, here, open])
  const remote = useBotAgents(bot, open)

  return useMemo(() => {
    if (!open || !id) return []
    const base = local ?? []
    if (!remote.length) return base
    const seen = new Set(base.map((row) => `${row.kind}:${row.id}`))
    const extra: MentionRow[] = []
    for (const agent of remote) {
      const key = `${agent.kind}:${agent.id}`
      if (seen.has(key)) continue
      seen.add(key)
      extra.push({
        name: mentionName(agent.name),
        kind: agent.kind,
        id: agent.id,
        line: rosterLine(agent),
      })
    }
    return extra.length ? [...base, ...extra] : base
  }, [open, id, local, remote])
}

/**
 * Every session of the bot's that can be named, newest first — not just the newest few: the menu
 * draws a handful while nothing is typed and searches the whole list behind a query, so a session
 * from months ago is reachable by its name. A read that fails leaves the bots that answered
 * standing rather than taking the whole menu down with it.
 */
async function sessionsOf(profileId: string, here: string | undefined): Promise<MentionRow[]> {
  // The exclusions run per row as the index hands it over, so the partition is walked once, and
  // only the rows a reader could name are materialised.
  const chats = await conversationsOf(profileId)
    .reverse()
    .filter(
      (chat) =>
        Boolean(chat.title.trim()) &&
        // A chat nobody has said anything in wears the default title, so there is nothing in it to
        // name; one the reader renamed to those same words is theirs and stays.
        (chat.title !== NEW_CHAT_TITLE || Boolean(chat.titleEdited)) &&
        !chat.canvasId &&
        chat.id !== here,
    )
    .toArray()
    .catch(quietly("Reading the sessions that may be mentioned"))
  return (chats ?? []).map((chat) => ({
    name: mentionName(chat.title),
    kind: "session" as const,
    id: chat.hermesSessionId,
    line: "Session",
  }))
}

/** The other bots on this bot's host, less the ones turned off. A bot added by hand has no host. */
async function botsOf(profileId: string, hostId: string | undefined): Promise<MentionRow[]> {
  if (!hostId) return []
  // Only a bot its host can name is offered: the line written for it carries the profile its host
  // knows, and a bot added by hand has only the name this device shows it by.
  const bots = await db.profiles
    .filter((one) => one.hostId === hostId && one.id !== profileId && !one.disabled)
    .toArray()
    .catch(quietly("Reading the bots that may be mentioned"))
  return (bots ?? []).flatMap((one) =>
    one.hermesProfile
      ? [{ name: one.name, kind: "bot" as const, id: one.hermesProfile, line: "Bot" }]
      : [],
  )
}
