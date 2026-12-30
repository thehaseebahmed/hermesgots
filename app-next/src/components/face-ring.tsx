/**
 * The face button's outer ring, carrying the one cue the host's live runs give: a turning arc while
 * it works, a slow blue ring while it waits on you, a red ring when its last run failed. Idle and
 * away draw nothing and the button's hairline is the ring. The loader turns out here rather than
 * round the coin inside, so the coin face can fill the button.
 */
import { cn } from "@/lib/utils"

import type { FaceState } from "./coin"

/** On the 60-unit ring box, matching the hold ring it shares the button's edge with. */
const RADIUS = 28
const LENGTH = 2 * Math.PI * RADIUS
/** The turning arc's length in the ring's own units: about a fifth of its circumference. */
const ARC = 36
const GAP = Math.round((LENGTH - ARC) * 100) / 100
/** A 75 px ring draws this about 3 px wide. */
const STROKE = 2.4

export function FaceRing({ state, className }: { state: FaceState; className?: string }) {
  if (state !== "busy" && state !== "waiting" && state !== "failed") return null
  const arc = state === "busy"
  const ink =
    state === "failed"
      ? "var(--destructive)"
      : state === "waiting"
        ? "var(--info)"
        : "var(--hub, var(--primary))"
  return (
    <svg
      aria-hidden
      data-face-cue={state}
      viewBox="0 0 60 60"
      className={cn("pointer-events-none absolute -inset-[2.5px]", className)}
      style={{ width: 75, height: 75 }}
    >
      <g className={cn("face-ring", arc ? "face-ring-arc" : "face-ring-pulse")}>
        <circle
          cx={30}
          cy={30}
          r={RADIUS}
          fill="none"
          stroke={ink}
          strokeWidth={STROKE}
          strokeLinecap={arc ? "round" : undefined}
          strokeDasharray={arc ? `${ARC} ${GAP}` : undefined}
          transform={arc ? "rotate(-90 30 30)" : undefined}
        />
      </g>
    </svg>
  )
}
