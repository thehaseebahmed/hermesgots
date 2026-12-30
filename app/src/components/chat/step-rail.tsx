import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/**
 * The mark down the left of a step or a row, and the line that joins it to the next one — the
 * timeline three pop-ups draw: a todo list, a run's tool calls, and a staged task's stages.
 *
 * `first` stands the mark level with the first line of the words beside it rather than in the row's
 * own 44px slot: a thought reads over several lines, and its first line is where the eye starts.
 */
export function StepRail({
  last,
  first,
  children,
}: {
  last: boolean
  /** The mark sits on the first line of what follows, not on the middle of a 44px row. */
  first?: boolean
  children: ReactNode
}) {
  return (
    <div className="relative w-7 shrink-0">
      <div className={cn("flex items-center justify-center", first ? "mt-2 h-6" : "h-11")}>
        {children}
      </div>
      {/* Runs from under this mark to the next one's. */}
      {!last && (
        <div
          className={cn(
            "absolute -bottom-1 left-1/2 w-px -translate-x-1/2 bg-border",
            first ? "top-8" : "top-10",
          )}
        />
      )}
    </div>
  )
}
