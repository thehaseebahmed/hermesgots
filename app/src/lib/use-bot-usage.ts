/**
 * Every bot's usage accounts from its host: the first read shows the known provider names in empty
 * tanks until the hosts answer, and a refresh keeps the numbers already on screen until the new
 * ones land. Accounts on one login share a tank, and each bot's fallback chain comes along for the
 * week-ahead plan rows.
 */
import { useCallback, useEffect, useState } from "react"

import {
  USAGE_PROVIDERS,
  usageProviderName,
  type Fallbacks,
  type UsageAccount,
} from "@/lib/provider-usage"
import { readBotsUsage, type UsageBotHost } from "@/lib/usage-host"

interface Held {
  accounts?: UsageAccount[]
  fallbacks?: Fallbacks
  reads?: number
  readAt?: number
}

const waitingAccounts = (bots: string[]): UsageAccount[] =>
  USAGE_PROVIDERS.map((provider) => ({
    id: provider,
    provider,
    name: usageProviderName(provider),
    bots: [...bots],
    windows: [],
    facts: [],
  }))

export function useBotUsage(sources: readonly UsageBotHost[], enabled = true) {
  const key = sources
    .map(({ bot, host }) => `${bot}\n${host.baseUrl}\n${host.apiKey}`)
    .join("\n--\n")
  const [held, setHeld] = useState<{ key: string; held: Held }>()

  useEffect(() => {
    if (!sources.length || !enabled) return
    let gone = false
    const read = async () => {
      let next: { accounts: UsageAccount[]; fallbacks: Fallbacks } | undefined
      try {
        next = await readBotsUsage(sources)
      } catch {
        next = undefined
      }
      if (gone) return
      setHeld((was) => {
        const old = was?.key === key ? was.held : undefined
        return {
          key,
          held: {
            // A failed refresh keeps what the screen already shows.
            accounts: next?.accounts ?? old?.accounts ?? [],
            fallbacks: next?.fallbacks ?? old?.fallbacks ?? {},
            reads: (old?.reads ?? 0) + (next !== undefined ? 1 : 0),
            ...(next !== undefined
              ? { readAt: Date.now() }
              : old?.readAt
                ? { readAt: old.readAt }
                : {}),
          },
        }
      })
    }
    void read()
    return () => {
      gone = true
    }
    // The key carries every bot, address and key; the sources array is read from this render.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [key, enabled])

  const mine = held?.key === key ? held.held : undefined
  const accounts = mine?.accounts
  const readAt = mine?.readAt
  const waiting = Boolean(enabled && sources.length > 0 && mine?.reads === undefined)
  const shown = waiting ? waitingAccounts(sources.map(({ bot }) => bot)) : (accounts ?? [])
  const fallbacks: Fallbacks = mine?.fallbacks ?? {}

  const refresh = useCallback(async () => {
    if (!sources.length) return false
    try {
      const next = await readBotsUsage(sources)
      setHeld((was) => {
        const old = was?.key === key ? was.held : undefined
        return {
          key,
          held: {
            accounts: next.accounts,
            fallbacks: next.fallbacks,
            reads: (old?.reads ?? 0) + 1,
            readAt: Date.now(),
          },
        }
      })
      return true
    } catch {
      return false
    }
    // The key names the connections; refresh reads the same sources as this render.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [key])

  return { accounts: shown, waiting, readAt, fallbacks, refresh }
}
