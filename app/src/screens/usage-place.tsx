/**
 * Usage in a hub: the same board the Screens story draws, reading every bot's host accounts from
 * today's `usage` route. The sidebar's Usage button opens it under `/bot/:bot/usage`.
 */
import { useCallback, useMemo } from "react"

import type { Bot } from "@/components/bots"
import { useDevice } from "@/components/responsive"
import { useNow } from "@/components/use-now"
import { UsageBoard } from "@/components/usage-screen"
import type { Profile } from "@/lib/db"
import { useBotUsage } from "@/lib/use-bot-usage"
import type { UsageBotHost } from "@/lib/usage-host"

export function UsagePlace({
  bot,
  bots,
  profiles,
  onBack,
  onAddProvider,
}: {
  /** The hub's own bot, used for the empty screen's face and as a name fallback. */
  bot: Bot
  /** Every bot the device holds, so an account's bots resolve to their faces and names. */
  bots: Bot[]
  /** Every bot profile with the host connection that holds its usage. */
  profiles: Profile[]
  onBack: () => void
  onAddProvider: () => void
}) {
  const phone = useDevice() === "phone"
  const now = useNow()
  const sources = useMemo<UsageBotHost[]>(
    () =>
      profiles
        .filter((one) => !one.disabled && one.baseUrl.trim() && one.apiKey.trim())
        .map((one) => ({
          bot: one.id,
          host: { baseUrl: one.baseUrl, apiKey: one.apiKey },
        })),
    [profiles],
  )
  const usage = useBotUsage(sources)
  const botOf = useCallback(
    (id: string) => bots.find((one) => one.id === id) ?? bot,
    [bot, bots],
  )
  return (
    <UsageBoard
      accounts={usage.accounts}
      now={now}
      waiting={usage.waiting}
      silent=""
      fallbacks={usage.fallbacks}
      botOf={botOf}
      emptyBot={bot.id}
      updatedAt={usage.readAt}
      onRefresh={usage.refresh}
      onBack={onBack}
      onAddProvider={onAddProvider}
      padded={false}
      phone={phone}
    />
  )
}
