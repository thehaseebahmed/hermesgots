/**
 * What the composer's `/` and `@` menus offer. `/` is the skills the bot's profile can run, read from
 * the Gots plugin the first time the menu opens. `@` is every enabled bot the device holds: this
 * host's siblings as `bot` mentions, another linked host's bots as its Hermes peer's mentions
 * (wearing their coin), a peer with no known bots as its hostname, external & A2A agents from the
 * host's roster (wearing their vendor mark when known), and the bot's other chats by title.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { MessageSquareIcon, ServerIcon, SparklesIcon } from "lucide-react"
import { createElement, useEffect, useState, type ReactNode } from "react"

import { CoinFace } from "@/components/coin-face"
import type { PickItem } from "@/components/pick-menu"
import { ProviderMark } from "@/components/provider-marks"
import type { Connection, SkillItem } from "@/chat-next/api"
import { ranked, type PickToken } from "@/chat-next/pick-token"
import { NEW_CHAT_TITLE } from "@/lib/chats"
import { db } from "@/lib/db"
import { agentKindAllowed } from "@/lib/developer-settings"
import { faceOf } from "@/lib/face"
import { hostLabel, profileSlugOf } from "@/lib/host-url"
import { AGENT_ROSTER_FEATURE, readAgentRoster, type RosterAgent } from "@/lib/host-agents"
import type { Mention } from "@/lib/mention-marker"
import { pluginInfo } from "@/lib/plugin-info"
import { skillsFor } from "@/lib/skill-list"
import { useOpenaiAnthropicAgentsShown } from "@/lib/use-developer-settings"

const MOST = 8

const TRANSPORT_LABELS: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  a2a: "A2A",
  mcp: "MCP",
}

export interface Picks {
  label: string
  items: (PickItem & { mention?: Mention })[]
  note?: string
}

export interface PicksReadout {
  /** The open menu's contents, or null while no `/` or `@` word is being typed. */
  picks: Picks | null
  /** The bot's enabled skills once read: the composer accents `/skill` words with them. */
  skillNames: string[]
}

interface MentionEntry {
  mention: Mention
  sub: string
  leading?: ReactNode
  icon?: typeof ServerIcon
}

/** An enabled bot on the device, with the host it belongs to and its own profile slug. */
interface LocalBot {
  name: string
  slug: string
  host: string
  sameHost: boolean
  leading: ReactNode
}

/** Whether a roster peer stands for this bot's host, named by host or by the peer's own id. */
const peerOfHost = (agent: RosterAgent, host: string) =>
  Boolean(host) && (agent.host === host || agent.id === host)

export function usePicks(
  botId: string,
  connection: Connection | undefined,
  token: PickToken | null,
  chatSession?: string,
): PicksReadout {
  const sign = token?.sign
  const server = connection?.server
  const apiKey = connection?.key
  const key = server && apiKey ? JSON.stringify([botId, server, apiKey]) : ""
  const apiAgentsShown = useOpenaiAnthropicAgentsShown() === true
  const [skills, setSkills] = useState<{ key: string; value: SkillItem[] | "failed" }>()
  const read = skills?.key === key ? skills.value : undefined
  useEffect(() => {
    if (sign !== "/" || !server || !apiKey || read !== undefined) return
    let live = true
    const forKey = key
    skillsFor(botId, { server, key: apiKey }).then(
      (value) => {
        if (live) setSkills({ key: forKey, value })
      },
      () => {
        if (live) setSkills({ key: forKey, value: "failed" })
      },
    )
    return () => {
      live = false
    }
  }, [sign, botId, server, apiKey, key, read])
  const active = read ?? (server && apiKey ? "reading" : undefined)

  const [rosterState, setRosterState] = useState<{ key: string; value: RosterAgent[] }>()
  const roster = rosterState?.key === key ? rosterState.value : undefined
  useEffect(() => {
    if (sign !== "@" || !server || !apiKey || roster !== undefined) return
    const controller = new AbortController()
    const forKey = key
    const conn = { baseUrl: server, apiKey }
    void pluginInfo(conn)
      .then((info) => {
        if (controller.signal.aborted) return []
        if (!info?.features.includes(AGENT_ROSTER_FEATURE)) return []
        return readAgentRoster(conn, controller.signal)
      })
      .then(
        (value) => {
          if (!controller.signal.aborted) setRosterState({ key: forKey, value })
        },
        () => {
          if (!controller.signal.aborted) setRosterState({ key: forKey, value: [] })
        },
      )
    return () => controller.abort()
  }, [sign, server, apiKey, key, roster])

  const localNamed = useLiveQuery(async () => {
    if (sign !== "@") return []
    const bot = await db.profiles.get(botId)
    const profiles = await db.profiles.toArray()
    const chats = await db.conversations.where("profileId").equals(botId).toArray()
    const threads: MentionEntry[] = chats
      .filter(
        (chat) =>
          chat.title.trim() &&
          chat.title !== NEW_CHAT_TITLE &&
          chat.hermesSessionId !== chatSession,
      )
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((chat) => ({
        mention: {
          name: chat.title.trim().replace(/\s+/g, " "),
          kind: "session",
          id: chat.hermesSessionId,
        },
        sub: "Thread",
        icon: MessageSquareIcon,
      }))
    // A bot its host cannot name still gets its profile from its address (`profileSlugOf`), since
    // `hermesProfile` is this device's own and a synced row does not carry it.
    const bots: LocalBot[] = profiles.flatMap((one) =>
      one.id === botId || one.disabled
        ? []
        : [
            {
              name: one.name,
              slug: profileSlugOf(one),
              host: hostLabel(one.baseUrl),
              sameHost: Boolean(bot?.hostId && one.hostId === bot.hostId),
              leading: createElement(CoinFace, {
                coin: { name: one.name, face: faceOf(one.face, one.id, one.runtime) },
                size: 24,
              }),
            },
          ],
    )
    return { bots, threads, activeHost: bot && bot.baseUrl ? hostLabel(bot.baseUrl) : "" }
  }, [sign, botId, chatSession])

  const skillNames = Array.isArray(active) ? active.map((skill) => skill.name) : []
  if (!token) return { picks: null, skillNames }
  if (token.sign === "/") {
    const list = Array.isArray(active) ? active : []
    const skills = list.map((skill) => ({ name: skill.name, sub: skill.description }))
    // A word that already names a skill — one picked before, its caret back at its end — offers
    // every skill with that one first, so the menu is the same one it was picked from.
    const named = skills.find((skill) => skill.name.toLowerCase() === token.query.toLowerCase())
    const items = (
      named ? [named, ...skills.filter((skill) => skill !== named)] : ranked(skills, token.query)
    )
      .slice(0, MOST)
      .map((skill) => ({ key: `skill:${skill.name}`, ...skill, icon: SparklesIcon }))
    return {
      picks: {
        label: "Skills and commands",
        items,
        note:
          active === "failed"
            ? "Couldn’t read this bot’s skills."
            : !Array.isArray(active)
              ? "Reading this bot’s skills…"
              : list.length
                ? `No skill matches “${token.query}”`
                : "This bot has no skills yet.",
      },
      skillNames,
    }
  }

  const local = localNamed && !Array.isArray(localNamed) ? localNamed : undefined
  const activeHost = local?.activeHost ?? ""
  const peerAgents = (roster ?? []).filter((agent) => agent.kind === "peer")
  const botEntries: MentionEntry[] = []
  const replacedHosts = new Set<string>()
  for (const one of local?.bots ?? []) {
    if (one.sameHost) {
      botEntries.push({
        mention: { name: one.name, kind: "bot", id: one.slug },
        sub: "Bot",
        leading: one.leading,
      })
      continue
    }
    if (one.host === activeHost) continue
    const peer = peerAgents.find((agent) => peerOfHost(agent, one.host))
    if (!peer) continue
    replacedHosts.add(one.host)
    botEntries.push({
      mention: {
        name: one.name,
        kind: "peer",
        id: one.slug === "default" ? peer.id : `${peer.id}/${one.slug}`,
      },
      sub: `Bot · ${peer.host ?? peer.name}`,
      leading: one.leading,
    })
  }

  const seen = new Set(botEntries.map((entry) => `${entry.mention.kind}:${entry.mention.id}`))
  const remoteEntries: MentionEntry[] = []
  for (const agent of (roster ?? []).filter((one) =>
    agentKindAllowed(one.transport ?? one.kind, apiAgentsShown),
  )) {
    if (agent.kind === "peer") {
      if (
        peerOfHost(agent, activeHost) ||
        [...replacedHosts].some((host) => peerOfHost(agent, host))
      )
        continue
      const key = `peer:${agent.id}`
      if (seen.has(key)) continue
      seen.add(key)
      remoteEntries.push({
        mention: { name: agent.name, kind: "peer", id: agent.id },
        sub: agent.host ? `${agent.host} · Hermes peer` : "Hermes peer",
        icon: ServerIcon,
      })
      continue
    }
    const transport = agent.transport ? TRANSPORT_LABELS[agent.transport] : undefined
    remoteEntries.push({
      mention: { name: agent.name, kind: agent.kind, id: agent.id },
      sub:
        agent.kind === "a2a"
          ? agent.host
            ? `A2A · ${agent.host}`
            : "A2A"
          : transport
            ? `External · ${transport}`
            : "External",
      leading: createElement(ProviderMark, {
        slug: agent.transport,
        name: agent.name,
        className: "size-4.5",
      }),
    })
  }
  const allEntries: MentionEntry[] = [...botEntries, ...remoteEntries, ...(local?.threads ?? [])]

  const items = ranked(
    allEntries.map((entry) => ({
      name: entry.mention.name,
      sub: entry.sub,
      mention: entry.mention,
      leading: entry.leading,
      icon: entry.icon,
    })),
    token.query,
  )
    .slice(0, MOST)
    .map((one) => ({
      key: `${one.mention.kind}:${one.mention.id}`,
      ...one,
    }))
  return {
    picks: {
      label: "Mention a bot, agent or thread",
      items,
      note: allEntries.length ? `Nothing matches “${token.query}”` : "No other threads or agents yet.",
    },
    skillNames,
  }
}
