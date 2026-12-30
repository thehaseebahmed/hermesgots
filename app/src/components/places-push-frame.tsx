/** The full-sized compact hub moves up, rather than a menu floating over its content. */
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { HubScope } from "./hub-scope"
import { Presence } from "./presence"
import { useDevice } from "./responsive"

export function PlacesPushFrame({
  bot,
  tray,
  children,
}: {
  bot: Bot
  tray?: ReactNode
  children: ReactNode
}) {
  const device = useDevice()
  if (device !== "phone") return children
  return (
    <HubScope
      bot={bot}
      className="[container-type:size] relative grid size-full min-h-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden bg-background"
    >
      <div className="relative min-h-0 overflow-hidden">
        <div data-places-page className="absolute inset-x-0 bottom-0 h-[100cqh]">
          {children}
        </div>
      </div>
      <div
        data-places-tray={tray ? "open" : "closed"}
        className={cn(
          "grid min-h-0 bg-background transition-[grid-template-rows] duration-200 ease-[var(--ease-emphasized-decelerate)] motion-reduce:transition-none",
          tray ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <Presence>{tray && <div className="pb-[var(--safe-bottom)]">{tray}</div>}</Presence>
        </div>
      </div>
    </HubScope>
  )
}
