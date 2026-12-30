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
