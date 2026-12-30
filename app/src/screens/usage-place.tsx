/**
 * Usage in a hub: the same board the Screens story draws, reading the bot's host accounts in
 * Spotlight or every bot's in Lineup. The sidebar's Usage button opens it under `/bot/:bot/usage`.
 */
import { useCallback, useMemo } from "react"

import type { Bot } from "@/components/bots"
import { useDevice } from "@/components/responsive"
import { useNow } from "@/components/use-now"
import { UsageBoard } from "@/components/usage-screen"
import type { Profile } from "@/lib/db"
import { USAGE_PROVIDERS } from "@/lib/provider-usage"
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
  /** The bot profiles this page reads: one in Spotlight, every bot in Lineup. */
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
  const botOf = useCallback((id: string) => bots.find((one) => one.id === id) ?? bot, [bot, bots])
  return (
    <UsageBoard
      accounts={usage.accounts}
      now={now}
      waiting={usage.waiting}
      silent=""
      offered={USAGE_PROVIDERS}
      onSetUpProvider={onAddProvider}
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
