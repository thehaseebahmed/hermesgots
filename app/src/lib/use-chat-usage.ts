/**
 * What a chat runs on, for the usage ring, card and edge note. Every figure is read from the bot's
 * host while the chat is on screen: the provider account behind the model the chat runs on, the
 * session's latest context use, and the bot's fallback chain for the card's Fallback line.
 *
 * The ring is always drawn, so what was last read stands until something newer replaces it: while a
 * read is out, when one fails, and on the next visit to the chat.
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

/**
 * What this session last read, by the same keys the hook holds, so a return draws it at once. An
 * account held as undefined was asked for and reported no usage.
 */
const accounts = new Map<string, UsageAccount | undefined>()
const contexts = new Map<string, SessionContext>()

/** Drops the kept readings, for a test that would otherwise run beside the last one. */
export function forgetChatUsage() {
  accounts.clear()
  contexts.clear()
}

/** An earlier reading without the windows that have filled again since, whose numbers are over. */
const stillTrue = (account: UsageAccount): UsageAccount => ({
  ...account,
  windows: account.windows.filter(({ resetsAt }) => !resetsAt || resetsAt > Date.now()),
})

export interface ChatUsageInput {
  host?: HostConnection
  botId: string
  /** The provider the chat's model runs on, where the model options or a pick names it. */
  provider?: string
  /** The model shown under the card's title, where the session holds no model of its own. */
  model?: string
  session?: string
  offered: boolean
  contextOffered: boolean
  fallbacksOffered?: boolean
  onScreen: boolean
  working: boolean
}

export interface ChatUsage {
  /** The account the chat runs on; none until it is read, or where its provider reports no usage. */
  run?: ChatRun
  context?: ChatContext
  /** Whether the account's first read is still out, so whether it reports usage isn't known. */
  reading: boolean
}

export function useChatUsage({
  host,
  botId,
  provider,
  model,
  session,
  offered,
  contextOffered,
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
    if (!host || !session || !onScreen || !contextOffered) return
    let gone = false
    void readSessionContext(host, session).then((value) => {
      if (value) contexts.set(contextKey, value)
      if (!gone) setContext({ key: contextKey, value: contexts.get(contextKey) })
    })
    return () => {
      gone = true
    }
  }, [host, session, onScreen, contextOffered, contextKey, round])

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

  const said = context?.key === contextKey ? context.value : contexts.get(contextKey)
  const askedProvider = provider || said?.provider
  const accountKey = `${base}\n${botId}\n${askedProvider ?? ""}`
  useEffect(() => {
    if (!host || !askedProvider || !onScreen || !offered) return
    let gone = false
    void readAccountUsage(host, askedProvider, botId)
      .catch(() => undefined)
      .then((read) => {
        // The host answers a read that failed as it does a provider with no limits, so an account
        // that has reported usage keeps its last reading through either.
        const kept = accounts.get(accountKey)
        const value = read ?? (kept && stillTrue(kept))
        accounts.set(accountKey, value)
        if (!gone) setAccount({ key: accountKey, value })
      })
    return () => {
      gone = true
    }
  }, [host, botId, askedProvider, onScreen, offered, accountKey, round])

  const answered = account?.key === accountKey
  const own = answered ? account.value : accounts.get(accountKey)
  const reading = offered && !!askedProvider && !answered && !accounts.has(accountKey)
  const pick = fallback?.key === fallbackKey ? fallback.value : undefined
  const run: ChatRun | undefined = own
    ? { own, on: own, ...(pick ? { fallback: fallbackAccount(pick) } : {}) }
    : undefined
  const card: ChatContext | undefined =
    said && said.size > 0
      ? { model: said.model ?? model ?? "", used: said.used, size: said.size }
      : undefined
  return { run, context: card, reading }
}
