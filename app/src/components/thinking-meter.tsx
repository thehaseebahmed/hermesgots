/**
 * How hard the bot thinks, called Effort on screen, as a meter: seven bars that climb with the level, and no bars lit for no
 * thinking. The button in the composer opens a slider with a stop for each level. A level
 * is taken as it is reached, so there is nothing to confirm.
 *
 * Drawn on the Chat board to be judged beside `thinking-chip.tsx`, which the app still uses.
 */
import { useRef, type Ref, type RefObject } from "react"

import { tick } from "@/lib/corners"
import { play } from "@/lib/sounds"
import { EFFORT_WORDS, THINKING_LEVELS, type Thinking } from "@/lib/thinking-level"
import { cn } from "@/lib/utils"
import { PillButton } from "./page-frame"
import { useDevice } from "./responsive"
import { AnchorDialog, BottomSheet, SheetHead } from "./sheets"
import { ThinkingSlider } from "./thinking-slider"

/** The seven bars at the size of an icon. */
function Bars({ level }: { level: Thinking }) {
  const lit = THINKING_LEVELS.indexOf(level)
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-5 shrink-0 fill-current">
      {THINKING_LEVELS.slice(1).map((one, i) => {
        const height = 4 + i * 2
        return (
          <rect
            key={one}
            x={0.4 + i * 2.9}
            y={18 - height}
            width={1.8}
            height={height}
            rx={0.9}
            className={cn(
              "transition-opacity duration-150 motion-reduce:transition-none",
              i >= lit && "opacity-25",
            )}
          />
        )
      })}
    </svg>
  )
}

export function ThinkingMeter({
  ref,
  level,
  open,
  onOpen,
}: {
  ref?: Ref<HTMLButtonElement>
  level: Thinking
  open?: boolean
  onOpen?: () => void
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={`Effort: ${EFFORT_WORDS[level]}`}
      aria-haspopup="dialog"
      data-popup-swap=""
      aria-expanded={open}
      onClick={onOpen}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-2.5 text-[15px] font-medium whitespace-nowrap",
        open ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent",
      )}
    >
      <Bars level={level} />
      {EFFORT_WORDS[level]}
    </button>
  )
}

export function ThinkingCard({
  level,
  own,
  anchor,
  onPick,
  onClose,
}: {
  level: Thinking
  /** The bot's own level, which Reset goes back to. */
  own: Thinking
  /** The meter's button, which the card stands over on a wider screen. */
  anchor: RefObject<HTMLElement | null>
  onPick: (level: Thinking) => void
  onClose: () => void
}) {
  const phone = useDevice() === "phone"
  // Focus opens on the slider, so the arrow keys work at once and Enter can't reset it.
  const slider = useRef<HTMLDivElement>(null)
  const title = (
    <span className={phone ? "text-xl tracking-tight" : "text-[17px]"}>
      <span className="text-muted-foreground">Effort</span>{" "}
      <span className="text-(--hub-fg)">{EFFORT_WORDS[level]}</span>
    </span>
  )
  const reset = level !== own && (
    <PillButton
      size={44}
      sound="none"
      label={`Reset to ${EFFORT_WORDS[own]}`}
      onClick={() => {
        tick()
        play("step")
        onPick(own)
        // Reset goes once it is pressed, and would take the focus with it.
        slider.current?.focus()
      }}
    >
      Reset
    </PillButton>
  )
  return phone ? (
    <BottomSheet label="Effort" onClose={onClose} initialFocus={slider}>
      <SheetHead title={title} action={reset} onClose={onClose} />
      <ThinkingSlider ref={slider} level={level} own={own} onPick={onPick} />
    </BottomSheet>
  ) : (
    <AnchorDialog
      label="Effort"
      anchor={anchor}
      onClose={onClose}
      initialFocus={slider}
      className="w-[264px] gap-0 px-3 pt-1 pb-3"
    >
      <div className="flex h-11 items-center justify-between pl-1 font-semibold">
        {title}
        {reset}
      </div>
      <ThinkingSlider ref={slider} compact level={level} own={own} onPick={onPick} />
    </AnchorDialog>
  )
}
