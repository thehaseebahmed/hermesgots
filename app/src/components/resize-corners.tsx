/**
 * The four corners a Resize preview is sized by: a rounded bracket round each corner of the card,
 * in a 44 px target, for the Mac overlay's Resize and the phone Bubble's. The card stands centred
 * across the stage with its bottom `bottom` px up it and grows about its bottom centre; the owner
 * draws it at the zoom this reports while a corner is held, and saves the zoom it lets go at.
 */
import { ScalingIcon } from "lucide-react"
import { useState, type KeyboardEvent, type PointerEvent } from "react"

import { StepSlider } from "@/components/step-slider"
import { bracket, CORNERS, GAP, TARGET, type Corner } from "@/lib/corners"
import { cn } from "@/lib/utils"

/** How far a corner's target reaches in over the card. */
const REACH = 10
/** How far an arrow key sizes the card. */
const STEP = 0.05

/** The card's size at a zoom of 1, in the stage's own pixels before `fit`. */
export interface ResizeCard {
  width: number
  height: number
  radius: number
}

export function ResizeCorners({
  card,
  zoom,
  fit,
  bottom,
  label,
  grow,
  bound,
  onHeld,
  onZoom,
}: {
  card: ResizeCard
  /** The zoom drawn now: the saved one, or the one under a held corner. */
  zoom: number
  /** How far the stage shrinks the card's pixels; a move under the pointer is divided back by it. */
  fit: number
  bottom: number
  /** What a screen reader hears the corner the keyboard holds as. */
  label: string
  /** The zoom after the top right corner moved (`dx`, `dy`) from where it stood at `from`, bounded. */
  grow: (from: number, dx: number, dy: number) => number
  /** The owner's bounds on a zoom. */
  bound: (zoom: number) => number
  /** The zoom under a held corner, or undefined once it lets go. */
  onHeld: (zoom: number | undefined) => void
  /** A zoom to save: a corner let go, or an arrow key. */
  onZoom: (zoom: number) => void
}) {
  const [drag, setDrag] = useState<{ x: number; y: number; corner: Corner; from: number }>()
  const scale = zoom * fit

  const onDown = (corner: Corner) => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.currentTarget.focus()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ x: e.clientX, y: e.clientY, corner, from: zoom })
    onHeld(zoom)
  }
  const onMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return
    const [dx, dy] = [(e.clientX - drag.x) / fit, (e.clientY - drag.y) / fit]
    // Out of the card is what grows it, whichever corner is held.
    const { side, rise } = drag.corner
    onHeld(grow(drag.from, side * dx, -rise * dy))
  }
  const onUp = () => {
    if (!drag) return
    setDrag(undefined)
    onZoom(zoom)
    onHeld(undefined)
  }
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const by =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? STEP
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? -STEP
          : 0
    if (!by) return
    e.preventDefault()
    onZoom(bound(zoom + by))
  }

  return CORNERS.map((corner, index) => {
    const { side, rise, cursor } = corner
    const radius = card.radius * scale + GAP
    // The circle's middle, from the target's inner corner.
    const inner = REACH - card.radius * scale
    return (
      <button
        key={index}
        type="button"
        // One corner is enough for the keyboard and a screen reader; the pointer has all four.
        aria-label={index ? undefined : label}
        aria-hidden={index ? true : undefined}
        tabIndex={index ? -1 : undefined}
        data-corner={`${rise > 0 ? "bottom" : "top"}-${side > 0 ? "right" : "left"}`}
        onPointerDown={onDown(corner)}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          setDrag(undefined)
          onHeld(undefined)
        }}
        onKeyDown={index ? undefined : onKey}
        className={cn(
          "group absolute touch-none rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          cursor,
        )}
        style={{
          width: TARGET,
          height: TARGET,
          left: `calc(50% + ${side * ((card.width * scale) / 2 - REACH + TARGET / 2) - TARGET / 2}px)`,
          bottom: bottom + (rise > 0 ? REACH - TARGET : card.height * scale - REACH),
        }}
      >
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox={`0 0 ${TARGET} ${TARGET}`}
          fill="none"
          strokeLinecap="round"
        >
          <g
            transform={`translate(${TARGET / 2} ${TARGET / 2}) scale(${side} ${-rise}) translate(${inner - TARGET / 2} ${TARGET / 2 - inner})`}
          >
            {/* A rim in the background's colour keeps the bracket clear of any wallpaper. */}
            <path d={bracket(radius)} strokeWidth={8} className="stroke-background" />
            <path
              d={bracket(radius)}
              strokeWidth={4}
              className="stroke-foreground transition-colors group-hover:stroke-primary group-active:stroke-primary motion-reduce:transition-none"
            />
          </g>
        </svg>
      </button>
    )
  })
}

/**
 * The Resize pill under what it sizes, which reads Done while the preview is open. It stands well
 * clear of the pictures above it and of the preview below, so it reads as its own control rather
 * than a caption of either.
 */
export function ResizeToggle({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => onOpen(!open)}
      className={cn(
        "mt-4 inline-flex h-11 items-center gap-2 self-center rounded-full bg-muted px-4 text-[15px] font-medium",
        open && "mb-2",
      )}
    >
      {!open && <ScalingIcon aria-hidden className="size-[18px]" />}
      {open ? "Done" : "Resize"}
    </button>
  )
}

/** How far one step of the Transparency slider fades a card. */
const TRANSPARENCY_STEP = 0.1

/**
 * A Resize preview's Transparency slider, in tenths from solid to `max`. `onHeld` reports the
 * transparency under the finger, or null once it lets go, so the preview fades while it is dragged;
 * `onChange` is the transparency to save.
 */
export function TransparencySlider({
  value,
  max,
  onHeld,
  onChange,
}: {
  value: number
  max: number
  onHeld: (transparency: number | null) => void
  onChange: (transparency: number) => void
}) {
  const percent = (step: number) => `${Math.round(step * TRANSPARENCY_STEP * 100)}%`
  return (
    <div className="flex flex-col gap-1">
      <StepSlider
        label="Transparency"
        step={Math.round(value / TRANSPARENCY_STEP)}
        last={Math.round(max / TRANSPARENCY_STEP)}
        words={percent}
        onHeld={(step) => onHeld(step === null ? null : step * TRANSPARENCY_STEP)}
        onStep={(step) => {
          const next = Math.round(step * TRANSPARENCY_STEP * 10) / 10
          if (next !== value) onChange(next)
        }}
      />
    </div>
  )
}
