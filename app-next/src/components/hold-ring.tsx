/**
 * The ring that fills round the face while it is held: 450 ms, the app's HOLD_MS, linear. Let go
 * before it closes and the press was a tap. A reader who asked for reduced motion gets no sweep; the
 * hold still opens Roster at the same moment.
 */
import { HOLD_MS } from "@/lib/press-hold"
import { cn } from "@/lib/utils"

export { HOLD_MS }

/** 2πr for the ring's radius of 28, so the dash covers the circle exactly. */
const LENGTH = 176

export function HoldRing({
  holding,
  size = 75,
  className,
}: {
  holding: boolean
  size?: number
  className?: string
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 60 60"
      className={cn("pointer-events-none absolute motion-reduce:hidden", className)}
      style={{ width: size, height: size }}
    >
      <circle
        cx={30}
        cy={30}
        r={28}
        fill="none"
        stroke="var(--hub, var(--primary))"
        strokeWidth={3}
        strokeLinecap="round"
        strokeDasharray={LENGTH}
        transform="rotate(-90 30 30)"
        style={{
          strokeDashoffset: holding ? 0 : LENGTH,
          transition: holding ? `stroke-dashoffset ${HOLD_MS}ms linear` : "none",
        }}
      />
    </svg>
  )
}
