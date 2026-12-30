/**
 * How hard the bot thinks, as the composer offers it: a chip in the box beside +, naming the level
 * the next message is thought at, and the ladder itself in a card above it — the shape this app's
 * menus take over a button at the foot of a screen.
 *
 * The chip always names a level. A chat that never picked one shows the bot's own, read off the
 * bot's settings, so the reader sees where they are before they change it; a pick belongs to the
 * chat or code session it was made in (`thinking-level.ts`, ADR 0351).
 *
 * It is drawn only where the host says it reads a run's options: a host older than that field
 * ignores them, and a control that changes nothing is worse than no control.
 */
import { BrainIcon, CheckIcon, ChevronDownIcon } from "lucide-react"
import { useEffect, useRef, useState, type Ref } from "react"
import { createPortal } from "react-dom"

import {
  THINKING_LEVELS,
  THINKING_NOTES,
  THINKING_WORDS,
  type Thinking,
} from "@/lib/thinking-level"
import { useThinking } from "@/lib/use-thinking"
import { cn } from "@/lib/utils"
import { Layer, Presence } from "./presence"
import { useDevice } from "./responsive"
import { BottomSheet } from "./sheets"

export function ThinkingChip({
  server,
  apiKey,
  level,
  onPick,
}: {
  server?: string
  apiKey?: string
  level?: Thinking
  onPick?: (level: Thinking) => void
}) {
  const thinking = useThinking(server, apiKey, { level, onPick })
  if (!thinking.offered) return null
  return <ThinkingPicker level={thinking.level} onPick={thinking.pick} />
}

/** Interactive thinking chip: opens a bottom sheet on a phone and a dropdown card on wider screens. */
export function ThinkingPicker({
  level,
  onPick,
}: {
  level: Thinking
  onPick: (level: Thinking) => void
}) {
  const phone = useDevice() === "phone"
  const button = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open || phone) return
    const away = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (card.current?.contains(target) || button.current?.contains(target)) return
      setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      setOpen(false)
      button.current?.focus()
    }
    window.addEventListener("pointerdown", away)
    window.addEventListener("keydown", escape)
    return () => {
      window.removeEventListener("pointerdown", away)
      window.removeEventListener("keydown", escape)
    }
  }, [open, phone])
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  const choose = (one: Thinking) => {
    close()
    onPick(one)
  }
  return (
    <span className="relative flex shrink-0 items-center">
      <ThinkingButton
        ref={button}
        level={level}
        open={open}
        popup={phone ? "dialog" : "menu"}
        onClick={() => setOpen((was) => !was)}
      />
      {phone
        ? createPortal(
            <Presence>
              {open && (
                <Layer className="fixed inset-0 z-40">
                  <BottomSheet label="How hard it thinks" onClose={close}>
                    <p className="px-2.5 pb-1 text-base font-semibold">Thinking</p>
                    <ThinkingLevels level={level} onPick={choose} />
                  </BottomSheet>
                </Layer>
              )}
            </Presence>,
            document.body,
          )
        : open && (
            <div
              ref={card}
              className={cn(
                "absolute bottom-full left-0 z-40 mb-2 flex w-[280px] flex-col rounded-2xl p-1.5",
                "bg-popover text-popover-foreground shadow-xl ring-1 ring-border",
              )}
            >
              <ThinkingLevels level={level} onPick={choose} />
            </div>
          )}
    </span>
  )
}

/** The chip itself: the level's word beside a 20 px brain (matching +), at the composer's text size. */
export function ThinkingButton({
  ref,
  level,
  open,
  popup = "menu",
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>
  level: Thinking
  open?: boolean
  popup?: "dialog" | "menu"
  onClick?: () => void
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={`How hard it thinks: ${THINKING_WORDS[level]}`}
      aria-haspopup={popup}
      aria-expanded={open}
      onClick={onClick}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full pr-2.5 pl-2 text-base font-medium whitespace-nowrap",
        open ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent",
      )}
    >
      <BrainIcon className="size-5 shrink-0" aria-hidden />
      {THINKING_WORDS[level]}
      <ChevronDownIcon className="size-4 shrink-0 opacity-70" aria-hidden />
    </button>
  )
}

/** The levels, one row each, for a story or a surface that draws them without a host to ask. */
export function ThinkingLevels({
  level,
  onPick,
}: {
  level: Thinking
  onPick?: (level: Thinking) => void
}) {
  return (
    <div role="menu" aria-label="How hard it thinks" className="flex flex-col">
      {THINKING_LEVELS.map((one) => (
        <button
          key={one}
          type="button"
          role="menuitemradio"
          aria-checked={one === level}
          onClick={() => onPick?.(one)}
          className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2.5 text-left hover:bg-accent"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{THINKING_WORDS[one]}</span>
            <span className="block text-xs text-muted-foreground">{THINKING_NOTES[one]}</span>
          </span>
          {one === level && <CheckIcon className="size-4 shrink-0" aria-hidden />}
        </button>
      ))}
    </div>
  )
}
