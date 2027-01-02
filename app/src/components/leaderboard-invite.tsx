/**
 * The leaderboard invitation a reader meets on their third day: a card on the box's edge, which grows
 * into the climb (`leaderboard-climb.tsx`) when it is opened. The chat and the box under it keep
 * working while it stands. Its drawing is the climb's own staircase, small.
 */
import { useRef } from "react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { BotCoin } from "./bot-coin"
import "./climb.css"

const PILL =
  "flex h-11 items-center justify-center rounded-full px-4 text-sm font-semibold whitespace-nowrap"

export function LeaderboardInvite({
  bot,
  onOpen,
  onLater,
}: {
  bot: Bot
  /** Given the card's box, for the climb to grow out of. */
  onOpen: (from: DOMRect) => void
  onLater: () => void
}) {
  const card = useRef<HTMLElement>(null)
  return (
    <section
      ref={card}
      aria-label="Community leaderboard"
      className="flex flex-col gap-3 rounded-3xl bg-(--band-board) p-4 shadow-lg ring-1 ring-border"
    >
      <div className="flex items-center gap-4">
        <Staircase bot={bot} />
        <div className="min-w-0">
          <h2 className="text-[17px] leading-snug font-semibold">There’s a spot for you</h2>
          <p className="text-sm text-pretty">
            See how your tokens stack up on the community leaderboard.
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onLater} className={cn(PILL, "font-medium hover:bg-accent")}>
          Not now
        </button>
        <button
          type="button"
          onClick={() => onOpen(card.current!.getBoundingClientRect())}
          className={cn(PILL, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          Take a look
        </button>
      </div>
    </section>
  )
}

/** Three steps climbed and a fourth still open, with the bot on the last of its three. */
function Staircase({ bot }: { bot: Bot }) {
  return (
    <span aria-hidden className="relative block h-16 w-22 shrink-0">
      <svg viewBox="0 0 88 64" className="climb-steps-mark absolute inset-0 size-full" fill="none">
        <path
          pathLength="1"
          d="M1 63V52H22V42H43V32H64"
          stroke="var(--hub)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect
          x="66"
          y="22"
          width="20.5"
          height="41"
          rx="2"
          stroke="var(--hub)"
          strokeWidth="1.5"
          strokeDasharray="3 3"
        />
      </svg>
      <span className="absolute top-0 left-[38px]">
        <BotCoin face={bot.face} label="" size={31} cue={false} />
      </span>
    </span>
  )
}
