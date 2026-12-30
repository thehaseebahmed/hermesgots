/**
 * A bot's hub colours for everything inside: the accent, its text and its wash, in light and dark.
 * A screen wraps itself in one so its rows, pills and buttons wear the bot they belong to.
 */
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { HubBotContext } from "./hub-bot-context"
import { HUB_CLASS, hubStyle } from "./coin"

export function HubScope({
  bot,
  away,
  className,
  children,
}: {
  bot: Bot
  away?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn(HUB_CLASS, className)}
      style={hubStyle(bot.face.hue, away ?? bot.presence === "offline")}
    >
      <HubBotContext.Provider value={bot}>{children}</HubBotContext.Provider>
    </div>
  )
}
