/**
 * Usage in a bot's hub: the same board the Screens story draws, reading this bot's host accounts
 * from today's `usage` route. The sidebar's Usage button opens it under `/bot/:bot/usage`.
 */
import { useCallback } from "react"

import type { Bot } from "@/components/bots"
import { useDevice } from "@/components/responsive"
import { useNow } from "@/components/use-now"
import { UsageBoard } from "@/components/usage-screen"
import type { HostConnection } from "@/lib/plugin-info"
import { useBotUsage } from "@/lib/use-bot-usage"

export function UsagePlace({
  bot,
  host,
  onBack,
  onAddProvider,
}: {
  bot: Bot
  host?: HostConnection
  onBack: () => void
  onAddProvider: () => void
}) {
  const phone = useDevice() === "phone"
  const now = useNow()
  const usage = useBotUsage(host, bot.id)
  const botOf = useCallback(() => bot, [bot])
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
