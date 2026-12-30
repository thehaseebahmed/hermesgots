/**
 * The mark each thing on the day's line wears, the same on the desktop's rows and the tablet's rail:
 * its kind's icon (or, where every bot's work is mixed, its bot's face), and round it how far along
 * it is, a piece for each step.
 */
import { CheckIcon, PauseIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { CoinFace } from "./coin-face"
import { DAY_ICON, type DayItem } from "./side-day-data"

const SIZE = 32
const RADIUS = SIZE / 2 - 1.25
/** A step's share of the ring, and the gap at its end, in the ring's own units. */
const PIECE = 10
const GAP = 2.6

/** One piece of the ring a step: solid once done, pulsing while it is on it, faint before that. */
function StepRing({ steps }: { steps?: DayItem["steps"] }) {
  const ring = {
    cx: SIZE / 2,
    cy: SIZE / 2,
    r: RADIUS,
    fill: "none",
    stroke: "var(--hub)",
    strokeWidth: 2.5,
  }
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className={cn(
        "absolute inset-0 -rotate-90",
        !steps && "motion-safe:animate-spin motion-safe:[animation-duration:1.6s]",
      )}
    >
      {steps ? (
        Array.from({ length: steps.of }, (_, i) => (
          <circle
            key={i}
            {...ring}
            data-step={i + 1 < steps.at ? "done" : i + 1 === steps.at ? "on" : "ahead"}
            pathLength={steps.of * PIECE}
            strokeDasharray={`${PIECE - GAP} ${steps.of * PIECE - PIECE + GAP}`}
            strokeDashoffset={-i * PIECE - GAP / 2}
            className={cn(
              i + 1 === steps.at && "motion-safe:animate-work-pulse",
              i + 1 > steps.at && "opacity-25",
            )}
          />
        ))
      ) : (
        <>
          <circle {...ring} className="opacity-25" />
          <circle {...ring} pathLength={100} strokeDasharray="28 72" strokeLinecap="round" />
        </>
      )}
    </svg>
  )
}

export function DayMark({ item, size = SIZE }: { item: DayItem; size?: number }) {
  const { state, bot, steps } = item
  const Icon = DAY_ICON[item.kind]
  const working = state === "working"
  return (
    <span
      className="relative inline-grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      {working && <StepRing steps={steps} />}
      {bot ? (
        <CoinFace coin={bot} size={working ? 24 : 28} cue={false} />
      ) : (
        <span
          className={cn(
            "grid place-items-center rounded-full",
            working ? "size-6 text-(--hub-fg)" : "size-7",
            state === "failed" && "bg-destructive/12 text-destructive-ink",
            state === "news" && "bg-info/12 text-info-ink",
            (state === "done" || state === "paused") && "bg-foreground/6 text-muted-foreground",
            state === "later" && "border border-dashed border-foreground/35 text-muted-foreground",
          )}
        >
          <Icon aria-hidden className="size-3.5" />
        </span>
      )}
      {(state === "done" || state === "paused" || (bot && !working)) && (
        <span
          aria-hidden
          className={cn(
            "absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full text-background ring-2 ring-sidebar",
            state === "failed"
              ? "bg-destructive"
              : state === "news"
                ? "bg-info"
                : "bg-muted-foreground",
          )}
        >
          {state === "done" ? (
            <CheckIcon strokeWidth={3} className="size-2.5" />
          ) : state === "paused" ? (
            <PauseIcon strokeWidth={3} className="size-2" />
          ) : (
            <Icon strokeWidth={2.5} className="size-2" />
          )}
        </span>
      )}
    </span>
  )
}
