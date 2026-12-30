/**
 * A long list's rows, drawn only near the part of it on screen. The list keeps its whole height, so
 * the scrollbar, a fling and a place far down it are what they are with every row there; the rows
 * out of reach are a stand-in as tall as they are. A list of every bot's threads can hold thousands,
 * and drawing them all held each page change, sync and tap for seconds.
 *
 * Rows go in runs of `RUN`, each a box that wears the list's own `className` (its gap or its rules),
 * so the look is the same however many runs there are. A run is drawn from a screen and a half away
 * and let go again past that, unless the keyboard is in it. A short list is drawn whole.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"

/** Rows in one run. */
const RUN = 12

/** How far outside the screen a run is drawn, in px: about a screen and a half of a phone. */
const REACH = 1200

const canWatch = typeof IntersectionObserver !== "undefined"

export function NearRows<T>({
  rows,
  row,
  height,
  gap = 0,
  className,
}: {
  rows: readonly T[]
  /** Draws one row, with its key. */
  row: (item: T) => ReactNode
  /** How tall a row stands, for one not drawn yet. */
  height: (item: T) => number
  /** The px between two rows, as `className` sets it. */
  gap?: number
  /** The list's own column: its gap or its dividing lines. */
  className: string
}) {
  if (!canWatch || rows.length <= RUN)
    return rows.length ? <div className={className}>{rows.map(row)}</div> : null
  const runs = Array.from({ length: Math.ceil(rows.length / RUN) }, (_, at) =>
    rows.slice(at * RUN, (at + 1) * RUN),
  )
  return runs.map((run, at) => (
    <Run
      key={at}
      className={className}
      tall={run.reduce((sum, item) => sum + height(item) + gap, -gap)}
      row={height(run[0]) + gap}
    >
      {() => run.map(row)}
    </Run>
  ))
}

function Run({
  className,
  tall,
  row,
  children,
}: {
  className: string
  /** The run's height while it is a stand-in. */
  tall: number
  /** From one row's top to the next, for the stand-in's picture of them. */
  row: number
  children: () => ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  // What the screen shows is drawn before the first paint, so a list never opens on stand-ins; the
  // observer, which answers a frame later, draws the rows within reach behind it.
  useLayoutEffect(() => {
    const at = box.current?.getBoundingClientRect()
    if (at && at.top < window.innerHeight && at.bottom > 0) setNear(true)
  }, [])
  useEffect(() => {
    const own = box.current
    if (!own) return
    const watcher = new IntersectionObserver(
      (seen) => {
        const now = seen.at(-1)!.isIntersecting
        if (now || !own.contains(document.activeElement)) setNear(now)
      },
      { root: own.closest("main"), rootMargin: `${REACH}px 0px` },
    )
    watcher.observe(own)
    return () => watcher.disconnect()
  }, [])
  return near ? (
    <div ref={box} className={className}>
      {children()}
    </div>
  ) : (
    <div
      ref={box}
      aria-hidden
      data-rows-away
      className="rows-away"
      style={{ height: tall, backgroundSize: `100% ${row}px` }}
    />
  )
}
