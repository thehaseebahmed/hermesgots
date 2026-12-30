import { useEffect, useState } from "react"

import { connectionKey } from "@/lib/connection"
import { cooldown, lacksRoute } from "@/lib/cooldown"
import type { Profile } from "@/lib/db"
import { usePluginFeatureOn } from "@/lib/features"
import { FOLLOW_UP_MS, READ_TIMEOUT_MS } from "@/lib/freshness"
import { listAgents, type AgentRosterItem, type HermesConfig } from "@/lib/hermes"
import { cachedHost, keepHost } from "@/lib/host-cache"
import { noteFailure } from "@/lib/report"

const ROUTE = "agents"
const memory = new Map<string, AgentRosterItem[]>()
const lastReadAt = new Map<string, number>()
const inFlight = new Map<string, Promise<AgentRosterItem[]>>()
const unsupported = cooldown()

function readAgents(config: HermesConfig, key: string): Promise<AgentRosterItem[]> {
  const pending = inFlight.get(key)
  if (pending) return pending
  if (unsupported.cooling(key)) return Promise.resolve([])
  const last = lastReadAt.get(key)
  if (last !== undefined && Date.now() - last < FOLLOW_UP_MS && memory.has(key)) {
    return Promise.resolve(memory.get(key) ?? [])
  }
  const request = (async () => {
    let agents: AgentRosterItem[]
    try {
      agents = await listAgents(config, AbortSignal.timeout(READ_TIMEOUT_MS))
    } catch (error) {
      if (await lacksRoute(config, error, "agent_roster")) {
        unsupported.start(key)
        return []
      }
      noteFailure("Reading the bot's agent roster", error)
      return memory.get(key) ?? (await cachedHost<AgentRosterItem[]>(config, ROUTE)) ?? []
    }
    unsupported.clear(key)
    lastReadAt.set(key, Date.now())
    if (JSON.stringify(memory.get(key)) !== JSON.stringify(agents)) {
      memory.set(key, agents)
      await keepHost(config, ROUTE, agents)
    }
    return agents
  })().finally(() => inFlight.delete(key))
  inFlight.set(key, request)
  return request
}

/**
 * Remote agents a bot's host reports (cross-host Hermes peers, A2A agents, and external agents
 * like Claude, ChatGPT or Antigravity). Answers immediately from `hostCache` (ADR 0132), refreshes
 * at most once per `FOLLOW_UP_MS`, and skips older plugins whose `info` omits `agent_roster`.
 */
export function useBotAgents(bot: Profile | undefined, open: boolean): AgentRosterItem[] {
  const baseUrl = bot?.baseUrl ?? ""
  const apiKey = bot?.apiKey ?? ""
  const key = bot && baseUrl ? connectionKey(bot) : ""
  const offered = usePluginFeatureOn(baseUrl ? { baseUrl, apiKey } : undefined, "agent_roster")
  const [agents, setAgents] = useState<AgentRosterItem[]>(() =>
    key ? (memory.get(key) ?? []) : [],
  )

  useEffect(() => {
    if (!open || !key || !baseUrl) return
    let cancelled = false
    const server = { baseUrl, apiKey }
    const cached = memory.get(key)
    if (cached) {
      setAgents(cached)
    } else {
      void cachedHost<AgentRosterItem[]>(server, ROUTE).then((stored) => {
        if (!cancelled && Array.isArray(stored)) {
          memory.set(key, stored)
          setAgents(stored)
        }
      })
    }
    if (offered === false)
      return () => {
        cancelled = true
      }
    void readAgents(server, key).then((fresh) => {
      if (!cancelled) setAgents(fresh)
    })
    return () => {
      cancelled = true
    }
  }, [open, key, baseUrl, apiKey, offered])

  return open && key ? agents : []
}
