import type { LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"

/** Lineup's mark for a row: the bot's face says whose it is, the badge on its corner what kind. */
export function FacedKind({
  bot,
  icon: Icon,
  waiting,
}: {
  bot: Bot
  icon: LucideIcon
  waiting?: boolean
}) {
  return (
    <span className="relative inline-flex size-7 shrink-0">
      <CoinFace
        coin={bot}
        size={28}
        cue={false}
        state={bot.presence === "offline" ? "offline" : undefined}
      />
      <span
        aria-hidden
        className={cn(
          "absolute -right-1.5 -bottom-1.5 inline-flex size-4 items-center justify-center rounded-full text-background ring-2 ring-sidebar",
          waiting ? "bg-info" : "bg-foreground",
        )}
      >
        <Icon className="size-2.5" />
      </span>
    </span>
  )
}
