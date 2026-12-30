/**
 * What a chat runs on, for the usage ring, card and edge note. Every figure is read from the bot's
 * host while the chat is on screen: the provider account behind the model the chat runs on, the
 * session's latest context use, and the bot's fallback chain for the card's Fallback line. A host
 * that reports no usage leaves the ring off, as a provider with no limits does.
 */
import { useEffect, useRef, useState } from "react"

import { onReconnect } from "@/lib/reach"
import type { HostConnection } from "@/lib/plugin-info"
import type { ChatContext } from "@/components/usage-chat"
import type { ChatRun, UsageAccount } from "@/lib/provider-usage"
import {
  fallbackAccount,
  readAccountUsage,
  readBotFallbacks,
  readSessionContext,
  type FallbackPick,
  type SessionContext,
} from "@/lib/usage-host"

interface Held<T> {
  key: string
  value?: T
}

export interface ChatUsageInput {
  host?: HostConnection
  botId: string
  /** The provider the chat's model runs on, where the model options or a pick names it. */
  provider?: string
  /** The model shown under the card's title, where the session holds no model of its own. */
  model?: string
  session?: string
  offered: boolean
  fallbacksOffered?: boolean
  onScreen: boolean
  working: boolean
}

export interface ChatUsage {
  run?: ChatRun
  context?: ChatContext
}

export function useChatUsage({
  host,
  botId,
  provider,
  model,
  session,
  offered,
  fallbacksOffered = false,
  onScreen,
  working,
}: ChatUsageInput): ChatUsage {
  const [account, setAccount] = useState<Held<UsageAccount>>()
  const [context, setContext] = useState<Held<SessionContext>>()
  const [fallback, setFallback] = useState<Held<FallbackPick>>()
  const [round, setRound] = useState(0)
  const wasWorking = useRef(false)

  useEffect(() => onReconnect(() => setRound((n) => n + 1)), [])
  // A turn that ends leaves a new context figure and a fresh account standing on the host.
  useEffect(() => {
    if (!working) return
    wasWorking.current = true
    return () => {
      if (wasWorking.current) {
        wasWorking.current = false
        setRound((n) => n + 1)
      }
    }
  }, [working])

  const base = host?.baseUrl ?? ""
  const contextKey = `${base}\n${session ?? ""}`
  useEffect(() => {
    if (!host || !session || !onScreen || !offered) return
    let gone = false
    void readSessionContext(host, session).then((value) => {
      if (gone) return
      setContext((was) =>
        was?.key === contextKey && value === undefined ? was : { key: contextKey, value },
      )
    })
    return () => {
      gone = true
    }
  }, [host, session, onScreen, offered, contextKey, round])

  const fallbackKey = `${base}\n${botId}`
  useEffect(() => {
    if (!host || !onScreen || !offered || !fallbacksOffered) return
    let gone = false
    void readBotFallbacks(host).then((picks) => {
      if (!gone) setFallback({ key: fallbackKey, value: picks[0] })
    })
    return () => {
      gone = true
    }
  }, [host, botId, onScreen, offered, fallbacksOffered, fallbackKey])

  const askedProvider =
    provider || (context?.key === contextKey ? context.value?.provider : undefined)
  const accountKey = `${base}\n${botId}\n${askedProvider ?? ""}`
  useEffect(() => {
    if (!host || !askedProvider || !onScreen || !offered) return
    let gone = false
    void readAccountUsage(host, askedProvider, botId).then(
      (value) => {
        if (!gone) setAccount({ key: accountKey, value })
      },
      () => {
        // A failed refresh keeps the numbers already on screen for this account.
        if (!gone) setAccount((was) => (was?.key === accountKey ? was : { key: accountKey }))
      },
    )
    return () => {
      gone = true
    }
  }, [host, botId, askedProvider, onScreen, offered, accountKey, round])

  const own = account?.key === accountKey ? account.value : undefined
  const said = context?.key === contextKey ? context.value : undefined
  const pick = fallback?.key === fallbackKey ? fallback.value : undefined
  const run: ChatRun | undefined = own
    ? { own, on: own, ...(pick ? { fallback: fallbackAccount(pick) } : {}) }
    : undefined
  const card: ChatContext | undefined =
    said && said.size > 0
      ? { model: said.model ?? model ?? "", used: said.used, size: said.size }
      : undefined
  return { run, context: card }
}
