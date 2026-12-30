import { useEffect, useRef, type ComponentProps, type ReactNode } from "react"
import { useRender } from "@base-ui/react/use-render"
import { TriangleAlertIcon } from "lucide-react"
import { Link } from "react-router"

import { Bot } from "@/components/bot"
import { UnreadDot, newsName } from "@/components/unread-dot"
import { cn } from "@/lib/utils"

/** A connectivity dot: green while its host checks in, grey once it goes stale. */
export function OnlineDot({ online }: { online?: boolean }) {
  if (online === undefined) return null
  return (
    <>
      <span
        aria-hidden
        className={cn(
          "block size-2.5 rounded-full",
          online ? "bg-success" : "bg-muted-foreground/40",
        )}
      />
      <span className="sr-only">{online ? "Online" : "Offline"}</span>
    </>
  )
}

/**
 * A bot (Hermes profile) as a small tappable card: its image over its name, the whole card being the
 * one press.
 *
 * `to` draws the card as the app's link rather than a button — a card that leads somewhere is a way
 * into a screen, and the app draws a way into a screen as an `a` (every list's rows) — so a thumb on
 * a phone and a middle-click on a desktop both do what the card looks like it does. Without it the
 * card acts where it stands: a pick among a strip of cards (New project), a toggle.
 *
 * `news` is the app's unread mark: the dot on the picture's corner, and the words in the name the card
 * is spoken as (`newsName`), since a card that only draws a dot says nothing to a screen reader.
 *
 * `size` is how much of a picture the card gives its bot: `sm` is the strip of faces a sheet picks from
 * (New project), `lg` the one the Chat list stands over its rows, where a bot is a door rather than a
 * choice and its face is what the reader aims at.
 */
export function BotCard({
  botId,
  name,
  selected = false,
  icon,
  warning,
  online,
  dimmed = false,
  news = false,
  size = "sm",
  to,
  className,
  ...props
}: Omit<ComponentProps<"button">, "type"> & {
  botId?: string
  name: string
  selected?: boolean
  /** Shown instead of the bot, e.g. for an "add" card. */
  icon?: ReactNode
  /** Flags the card, with this as its accessible description. */
  warning?: string
  /** A dot for whether its host is checking in; none when unknown. */
  online?: boolean
  /** Turned off. */
  dimmed?: boolean
  /** Something unread: the dot on the picture's corner, and the words in the card's own name. */
  news?: boolean
  /** How much of the card the bot's picture takes. */
  size?: "sm" | "lg"
  /** Where the card leads, where it is a door: drawn as a link rather than a button. */
  to?: string
}) {
  const ref = useRef<HTMLElement>(null)
  // A card among a set of them (a strip New project picks from) is a radio: one of N says which is
  // chosen with `aria-checked`, where a lone toggle says it with `aria-pressed`. An element may not
  // say either on a link: a door is not a state.
  const oneOfMany = props.role === "radio"
  const toggles = !to && !oneOfMany && !icon
  const large = size === "lg"

  // Keep the selected bot visible in a scrolled strip.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [selected])

  return useRender({
    ref,
    defaultTagName: "button",
    render: to ? <Link to={to} /> : undefined,
    props: {
      // A button's own type, and nothing an anchor would not wear.
      ...(to ? {} : { type: "button" as const }),
      "aria-pressed": toggles ? selected : undefined,
      "aria-checked": oneOfMany ? selected : undefined,
      "aria-label": news ? newsName(name) : undefined,
      className: cn(
        "relative flex w-19 shrink-0 flex-col items-center gap-1 rounded-2xl bg-card px-1.5 pt-2 pb-1.5 text-card-foreground ring-1 ring-foreground/10 transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
        // A tile over a list is plain at rest: a face and a name are the whole of what it is, and a
        // card under each of them read as a band lying over the rows (ADR 0211). It takes the muted
        // background under the mouse and under the keyboard's focus, so the tile a press lands on is
        // the one the eye can see.
        large && "w-auto gap-1.5 bg-transparent px-1 pt-1 pb-1.5 focus-visible:bg-muted",
        selected && "bg-primary/10 ring-2 ring-primary hover:bg-primary/15",
        dimmed && "text-muted-foreground",
        className,
      ),
      ...props,
      children: (
        <>
          {online !== undefined && !warning && (
            <span className="absolute top-1.5 right-1.5">
              <OnlineDot online={online} />
            </span>
          )}
          {warning && (
            <span className="absolute top-1 right-1 text-warning">
              <TriangleAlertIcon aria-hidden className="size-3.5" />
              <span className="sr-only">{warning}</span>
            </span>
          )}
          <span
            aria-hidden
            className={cn(
              "relative flex items-center justify-center text-muted-foreground",
              large ? "aspect-square w-2/3" : "size-10",
            )}
          >
            {icon ?? (
              <Bot
                id={botId}
                className={cn(
                  // The bot art ships with transparent margin around it, which reads as space between
                  // two tiles even when their boxes touch: a little over its box, the face fills the
                  // tile the way a picture does and the margin becomes the air between them.
                  large ? "size-full scale-[1.15]" : "size-10",
                  dimmed && "opacity-40",
                )}
              />
            )}
            {news && (
              <UnreadDot
                glow={false}
                className={cn(
                  "absolute -top-0.5 -right-0.5 ring-2",
                  // The dot's halo is the surface behind it: the card where the card is one, and the
                  // list's own background under a plain tile.
                  large ? "ring-background" : "ring-card",
                )}
              />
            )}
          </span>
          <span
            className={cn(
              "w-full text-center",
              large ? "line-clamp-2 text-sm leading-tight" : "truncate text-xs",
              selected && "font-semibold",
            )}
          >
            {name}
          </span>
        </>
      ),
    },
  })
}
