import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/**
 * The box a list of rows is drawn in: one frame owns the radius and the hairline, and the `ul` inside
 * it is the scroller, so a list is its rows and nothing else. A caller gives it the height it has —
 * a `max-h-*`, and a radius where its sheet's boxes are rounder — and its own rows, which keep their
 * tick, their plus or their one line.
 *
 * The scroller is the frame's flex part, so the box is only ever as tall as its rows: a caller whose
 * rows have a room to fill gives the frame that room as a ceiling (`max-h-full`) and its floor
 * (`min-h-*`), and the list grows into it and scrolls there — the border hugs the rows rather than
 * enclosing the dead space a stretched box would leave under them. New Project does this from `lg`,
 * where its sheet is a side drawer; the phone's sheet below it keeps the `max-h-*` that is its size.
 *
 * The frame wears the radius and clips what it holds, and the scroller inside wears neither, so the
 * bar is cut by the corner rather than painted across it. The clip is here rather than an inset on
 * the bar: the bar is the engine's own — `scrollbar-width: thin`, ADR 0184 — and there is no
 * cross-engine way to inset its track, while an inset still leaves the rail crossing the arc by
 * about a pixel.
 */
export function ScrollFrame({
  children,
  className,
}: {
  children: ReactNode
  /** The room the list is given — a ceiling, and a floor — and a radius rounder than this one. */
  className?: string
}) {
  return (
    <div
      data-slot="scroll-frame"
      className={cn("flex flex-col overflow-hidden rounded-2xl border", className)}
    >
      <ul
        data-slot="scroll-frame-list"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto p-1"
      >
        {children}
      </ul>
    </div>
  )
}
