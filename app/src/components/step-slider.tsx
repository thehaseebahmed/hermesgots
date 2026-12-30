import { useState, type KeyboardEvent, type PointerEvent } from "react"

/**
 * A slider that stops at a few steps, each marked on its track. The thumb follows the finger from
 * step to step (`onHeld`, for a preview to follow it) and the step is saved when it lets go
 * (`onStep`); arrow keys, Home and End save at once.
 */
export function StepSlider({
  label,
  step,
  last,
  words,
  onStep,
  onHeld,
}: {
  label: string
  /** The step saved, from 0 to `last`. */
  step: number
  last: number
  /** What a step says, over the track's end and to a screen reader; `held` while it is dragged. */
  words: (step: number, held: boolean) => string
  onStep: (step: number) => void
  /** The step under the finger, or null once it lets go. */
  onHeld?: (step: number | null) => void
}) {
  const [held, setHeld] = useState<number | null>(null)
  const at = held ?? step
  const said = words(at, held !== null)
  const pct = (at / last) * 100

  const hold = (next: number | null) => {
    setHeld(next)
    if (next !== held) onHeld?.(next)
  }
  const clamp = (i: number) => Math.min(last, Math.max(0, i))
  const stepAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return clamp(Math.round(((e.clientX - r.left) / r.width) * last))
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const to =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? at + 1
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? at - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null
    if (to === null) return
    e.preventDefault()
    onStep(clamp(to))
  }

  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm font-medium text-primary tabular-nums">{said}</span>
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={said}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          hold(stepAt(e))
        }}
        onPointerMove={(e) => {
          if (held !== null) hold(stepAt(e))
        }}
        onPointerUp={() => {
          if (held === null) return
          onStep(held)
          hold(null)
        }}
        onPointerCancel={() => hold(null)}
        className="relative mx-3 h-11 cursor-pointer touch-none outline-none select-none [&:focus-visible>[data-thumb]]:ring-ring"
      >
        <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-muted" />
        <span
          className="absolute top-1/2 left-0 h-1.5 -translate-y-1/2 rounded-full bg-primary"
          style={{ width: `${pct}%` }}
        />
        {Array.from({ length: last + 1 }, (_, i) => (
          <span
            key={i}
            aria-hidden
            className={
              "absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full " +
              (i <= at ? "bg-primary-foreground/70" : "bg-muted-foreground/50")
            }
            style={{ left: `${(i / last) * 100}%` }}
          />
        ))}
        <span
          data-thumb
          aria-hidden
          className="absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary shadow-md ring-4 ring-background transition-[left] duration-150 motion-reduce:transition-none"
          style={{ left: `${pct}%` }}
        />
      </div>
    </>
  )
}
