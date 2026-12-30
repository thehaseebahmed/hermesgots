/**
 * A bot's usage accounts from its host: the first read shows the known provider names in empty
 * tanks until the host answers, and a refresh keeps the numbers already on screen until the new
 * ones land. The same read gives the bots' fallback chain for the week-ahead plan rows.
 */
import { useCallback, useEffect, useMemo, useState } from "react"

import type { HostConnection } from "@/lib/plugin-info"
import {
  USAGE_PROVIDERS,
  usageProviderName,
  type Fallbacks,
  type UsageAccount,
} from "@/lib/provider-usage"
import { readBotFallbacks, readBotUsage, type FallbackPick } from "@/lib/usage-host"

interface Held {
  accounts?: UsageAccount[]
  reads?: number
  readAt?: number
}

const waitingAccounts = (botId: string): UsageAccount[] =>
  USAGE_PROVIDERS.map((provider) => ({
    id: provider,
    provider,
    name: usageProviderName(provider),
    bots: [botId],
    windows: [],
    facts: [],
  }))

export function useBotUsage(host: HostConnection | undefined, botId: string, enabled = true) {
  const base = host?.baseUrl
  const apiKey = host?.apiKey
  const key = `${base ?? ""}\n${apiKey ?? ""}\n${botId}`
  const [held, setHeld] = useState<{ key: string; held: Held }>()
  const [picks, setPicks] = useState<{ key: string; picks: FallbackPick[] }>()
  const connection = useMemo<HostConnection | undefined>(
    () => (base !== undefined && apiKey !== undefined ? { baseUrl: base, apiKey } : undefined),
    [base, apiKey],
  )

  useEffect(() => {
    if (!connection || !enabled) return
    let gone = false
    const read = async () => {
      let accounts: UsageAccount[] | undefined
      try {
        accounts = await readBotUsage(connection, botId)
      } catch {
        accounts = undefined
      }
      const picks = await readBotFallbacks(connection)
      if (gone) return
      setHeld((was) => {
        const old = was?.key === key ? was.held : undefined
        return {
          key,
          held: {
            // A failed refresh keeps what the screen already shows.
            accounts: accounts ?? old?.accounts ?? [],
            reads: (old?.reads ?? 0) + (accounts !== undefined ? 1 : 0),
            ...(accounts !== undefined
              ? { readAt: Date.now() }
              : old?.readAt
                ? { readAt: old.readAt }
                : {}),
          },
        }
      })
      setPicks({ key, picks })
    }
    void read()
    return () => {
      gone = true
    }
  }, [connection, botId, enabled, key])

  const mine = held?.key === key ? held.held : undefined
  const accounts = mine?.accounts
  const readAt = mine?.readAt
  const waiting = Boolean(connection && enabled && mine?.reads === undefined)
  const shown = waiting ? waitingAccounts(botId) : (accounts ?? [])
  const botPicks = useMemo(() => (picks?.key === key ? picks.picks : []), [picks, key])

  const refresh = useCallback(async () => {
    if (!connection) return false
    try {
      const [next, chain] = await Promise.all([
        readBotUsage(connection, botId),
        readBotFallbacks(connection),
      ])
      setHeld((was) => {
        const old = was?.key === key ? was.held : undefined
        return {
          key,
          held: {
            accounts: next,
            reads: (old?.reads ?? 0) + 1,
            readAt: Date.now(),
          },
        }
      })
      setPicks({ key, picks: chain })
      return true
    } catch {
      return false
    }
  }, [connection, botId, key])

  const fallbacks: Fallbacks = useMemo(() => {
    if (!accounts?.length || !botPicks.length) return {}
    const ids = botPicks
      .map((pick) => accounts.find((account) => account.provider === pick.provider)?.id)
      .filter((id): id is string => Boolean(id))
    return ids.length ? { [botId]: ids } : {}
  }, [accounts, botPicks, botId])

  return { accounts: shown, waiting, readAt, fallbacks, refresh }
}
