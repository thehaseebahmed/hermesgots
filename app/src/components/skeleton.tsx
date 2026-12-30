/**
 * A list's or detail's skeleton: pulsing blocks in the shape of the rows or cards the host read
 * will fill, with a status line for screen readers. The blocks stay off for the first frame, so a
 * read that answers at once never flashes them. The content a read lands on takes `m-loaded` so it
 * fades in (`src/index.css`).
 */
import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"

export type SkeletonShape = "rows" | "cards"

/** The default number of rows or cards drawn for a shape. */
const DEFAULT_COUNT: Record<SkeletonShape, number> = { rows: 3, cards: 4 }

export function Skeleton({
  shape = "rows",
  count = DEFAULT_COUNT[shape],
  label,
  className,
}: {
  shape?: SkeletonShape
  count?: number
  /** What screen readers hear while the read is pending. */
  label: string
  className?: string
}) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  if (!shown) return null
  return (
    <div role="status" data-skeleton={shape} className={cn("m-skeleton flex flex-col", className)}>
      <span className="sr-only">{label}</span>
      {shape === "rows" ? (
        <div
          aria-hidden
          className="divide-y divide-border/20 overflow-hidden rounded-[20px] bg-card"
        >
          {Array.from({ length: count }, (_, i) => (
            <div key={i} className="flex min-h-[60px] items-center gap-3 px-4 py-2">
              <span data-skeleton-block className="m-skeleton-block size-9 shrink-0 rounded-xl" />
              <span className="min-w-0 flex-1 space-y-1.5">
                <span
                  data-skeleton-block
                  className="m-skeleton-block block h-3.5 w-1/2 rounded-full"
                />
                <span
                  data-skeleton-block
                  className="m-skeleton-block block h-3 w-1/3 rounded-full"
                />
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div aria-hidden className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: count }, (_, i) => (
            <div
              key={i}
              className="flex min-w-0 flex-col gap-2 rounded-3xl bg-card p-4"
            >
              <span data-skeleton-block className="m-skeleton-block h-20 w-full rounded-2xl" />
              <span data-skeleton-block className="m-skeleton-block h-3.5 w-2/3 rounded-full" />
              <span data-skeleton-block className="m-skeleton-block h-3 w-2/5 rounded-full" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
