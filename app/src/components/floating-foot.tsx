/**
 * What stands at a screen's foot, floating over the end of its page: the box, a docked card, the
 * row of places. The page scrolls behind it and shows through round it; only its lowest edge fades,
 * so a row never ends in half a line under the box.
 */
import { useLayoutEffect, useState, type ReactNode, type Ref } from "react"
import { flushSync } from "react-dom"

import { onPageCommit } from "@/lib/motion"

export function FloatingFoot({ ref, children }: { ref: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div
      ref={ref}
      className="m-foot pointer-events-none absolute inset-x-0 bottom-0 z-10 *:not-data-foot-slot:pointer-events-auto"
    >
      <FootFade className="h-14" />
      {children}
    </div>
  )
}

/** The fade under a floating foot: solid at the screen's edge, gone before the box's top. */
export function FootFade({ className }: { className: string }) {
  return (
    <div
      aria-hidden
      data-foot-slot
      className={`absolute inset-x-0 bottom-0 -z-10 bg-linear-to-t from-background to-transparent ${className}`}
    />
  )
}

/**
 * How tall an element takes up the page's end: its own height less any part marked
 * `data-foot-unpadded`, such as the composer's folded Steps list, whose opening must not move the
 * chat above it.
 */
function endHeight(el: HTMLElement) {
  let height = el.offsetHeight
  for (const part of el.querySelectorAll<HTMLElement>("[data-foot-unpadded]")) {
    height -= part.offsetHeight
  }
  return Math.max(0, height)
}

/** How tall an element is drawn, kept current as it grows and shrinks. */
// oxlint-disable-next-line react/only-export-components
export function useHeight() {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const [height, setHeight] = useState(0)
  // A watcher reports an element's size as soon as it starts watching, and on each change after.
  useLayoutEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => setHeight(endHeight(el)))
    watch.observe(el)
    // A page change takes its snapshot before a watcher reports, so the page it opens would slide
    // in padded for the old page's box and then jump: it is measured as the change commits.
    const stop = onPageCommit(() => flushSync(() => setHeight(endHeight(el))))
    return () => {
      watch.disconnect()
      stop()
    }
  }, [el])
  return [setEl, el ? height : 0] as const
}
