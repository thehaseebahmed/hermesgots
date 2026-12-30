/**
 * The live account reads behind Usage and a chat's ring: one provider's answer from the host's
 * `usage` route, the four providers Hermes reads by itself, a chat's session context and a bot's
 * fallback chain. Each is bounded by `READ_TIMEOUT_MS`, and one provider that fails never hides
 * another's answer.
 */
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import {
  USAGE_PROVIDERS,
  usageAccountIn,
  usageProviderName,
  type Fallbacks,
  type UsageAccount,
} from "@/lib/provider-usage"

/** The plugin feature that serves the `usage` route. */
export const USAGE_FEATURE = "usage"

export interface HostUsageOptions {
  signal?: AbortSignal
}

/** One provider's account from this bot's host, or undefined where it reports no limits. */
export async function readAccountUsage(
  host: HostConnection,
  provider: string,
  bot: string,
  options: HostUsageOptions = {},
): Promise<UsageAccount | undefined> {
  const query = new URLSearchParams({ provider })
  const body = await pluginCall<unknown>(host, `/usage?${query}`, {
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
      : AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return usageAccountIn(body, { provider, bot })
}

/** Every provider account this bot's host reports usage for, in the app's provider order. */
export async function readBotUsage(
  host: HostConnection,
  bot: string,
  options: HostUsageOptions = {},
): Promise<UsageAccount[]> {
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
    : AbortSignal.timeout(READ_TIMEOUT_MS)
  let failed = 0
  const answers = await Promise.all(
    USAGE_PROVIDERS.map(async (provider) => {
      try {
        return usageAccountIn(
          await pluginCall<unknown>(host, `/usage?${new URLSearchParams({ provider })}`, {
            signal,
          }),
          { provider, bot },
        )
      } catch {
        failed += 1
        return undefined
      }
    }),
  )
  // Every provider failing is the host being unreachable, not every provider having no limits: a
  // later refresh must leave the numbers already on screen where they are.
  if (failed === USAGE_PROVIDERS.length) throw new Error("Could not read usage from the host.")
  return answers.filter((account): account is UsageAccount => account !== undefined)
}

/** One bot and the host connection that holds its usage. */
export interface UsageBotHost {
  bot: string
  host: HostConnection
}

export interface BotsUsageRead {
  accounts: UsageAccount[]
  fallbacks: Fallbacks
}

/**
 * One account per login: bots whose hosts report the same provider and identity share a tank.
 * Accounts without an identity stay apart, one for each bot, and every account gets an id that
 * names its login or bot so two bots never collide in a list.
 */
export function mergeUsageAccounts(
  reads: readonly { bot: string; accounts: UsageAccount[] }[],
): UsageAccount[] {
  const merged: UsageAccount[] = []
  const byLogin = new Map<string, UsageAccount>()
  for (const { accounts } of reads) {
    for (const account of accounts) {
      const login = account.identity ? `${account.provider}\n${account.identity}` : undefined
      const held = login ? byLogin.get(login) : undefined
      if (held) {
        for (const bot of account.bots) if (!held.bots.includes(bot)) held.bots.push(bot)
        if (
          !held.windows.length &&
          !held.facts.length &&
          (account.windows.length || account.facts.length)
        ) {
          held.windows = account.windows
          held.facts = account.facts
          held.plan = account.plan
          held.deciding = account.deciding
          held.login = account.login
        }
        continue
      }
      const copy = { ...account, bots: [...account.bots] }
      if (login) byLogin.set(login, copy)
      merged.push(copy)
    }
  }
  return merged.map((account) => ({
    ...account,
    id: `${account.provider}:${account.identity ?? account.bots[0] ?? "account"}`,
  }))
}

/**
 * Every bot's accounts and fallback chain. One bot whose host fails leaves the others' answers
 * standing. Every host failing is the hosts being unreachable, so the read fails instead of
 * answering no accounts.
 */
export async function readBotsUsage(
  sources: readonly UsageBotHost[],
  options: HostUsageOptions = {},
): Promise<BotsUsageRead> {
  if (!sources.length) return { accounts: [], fallbacks: {} }
  let failed = 0
  const answered = await Promise.all(
    sources.map(async ({ bot, host }) => {
      try {
        const [accounts, picks] = await Promise.all([
          readBotUsage(host, bot, options),
          readBotFallbacks(host, options),
        ])
        return { bot, accounts, picks }
      } catch {
        failed += 1
        return undefined
      }
    }),
  )
  if (failed === sources.length) throw new Error("Could not read usage from the host.")
  const live = answered.filter(
    (one): one is { bot: string; accounts: UsageAccount[]; picks: FallbackPick[] } =>
      one !== undefined,
  )
  const accounts = mergeUsageAccounts(live)
  const fallbacks: Fallbacks = {}
  for (const { bot, picks } of live) {
    const ids = picks.flatMap((pick) => {
      const own =
        accounts.find(
          (account) => account.provider === pick.provider && account.bots.includes(bot),
        ) ?? accounts.find((account) => account.provider === pick.provider)
      return own ? [own.id] : []
    })
    const unique = [...new Set(ids)]
    if (unique.length) fallbacks[bot] = unique
  }
  return { accounts, fallbacks }
}

export interface SessionContext {
  model?: string
  provider?: string
  used: number
  size: number
}

/** A chat's latest context use from the plugin's `context` record, or undefined where it holds none. */
export async function readSessionContext(
  host: HostConnection,
  session: string,
  options: HostUsageOptions = {},
): Promise<SessionContext | undefined> {
  try {
    const body = await pluginCall<Record<string, unknown>>(
      host,
      `/sessions/${encodeURIComponent(session)}/context`,
      {
        signal: options.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
          : AbortSignal.timeout(READ_TIMEOUT_MS),
      },
    )
    const used = typeof body.prompt_tokens === "number" ? body.prompt_tokens : undefined
    const size = typeof body.context_length === "number" ? body.context_length : undefined
    if (!used || !size || used < 0 || size <= 0) return undefined
    return {
      ...(typeof body.model === "string" && body.model ? { model: body.model } : {}),
      ...(typeof body.provider === "string" && body.provider ? { provider: body.provider } : {}),
      used,
      size,
    }
  } catch {
    return undefined
  }
}

export interface FallbackPick {
  provider: string
  model: string
}

/** The bot's fallback chain from its host, empty where it has none or the host doesn't offer it. */
export async function readBotFallbacks(
  host: HostConnection,
  options: HostUsageOptions = {},
): Promise<FallbackPick[]> {
  try {
    const body = await pluginCall<{ fallbacks?: unknown }>(host, "/fallbacks", {
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
        : AbortSignal.timeout(READ_TIMEOUT_MS),
    })
    if (!Array.isArray(body.fallbacks)) return []
    return body.fallbacks.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return []
      const one = entry as { provider?: unknown; model?: unknown }
      return typeof one.provider === "string" &&
        one.provider.trim() &&
        typeof one.model === "string" &&
        one.model.trim()
        ? [{ provider: one.provider.trim(), model: one.model.trim() }]
        : []
    })
  } catch {
    return []
  }
}

/** A fallback's account name for a chat's Fallback line, with no limits read for it. */
export function fallbackAccount(pick: FallbackPick): UsageAccount {
  return {
    id: `fallback:${pick.provider}`,
    provider: pick.provider,
    name: usageProviderName(pick.provider),
    bots: [],
    windows: [],
    facts: [],
  }
}
