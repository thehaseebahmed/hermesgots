/**
 * The quiet a scrollbar is given before it steps aside: 800ms after an element's last scroll its
 * bar is taken away, and the next scroll brings it back. Long enough that a reader pausing mid-page
 * keeps their bar, short enough that it is out of the way by the time they are reading.
 */
export const SCROLL_IDLE_MS = 800

/**
 * What marks an element whose scrolling has stopped, and which `index.css` paints the bar away on.
 */
const IDLE = "data-scroll-idle"

/**
 * A scrollbar that is not being used steps aside. The bar leaves because the ask was for it to get
 * out of the way, and `SCROLL_IDLE_MS` is the quiet it takes; the mark is `data-scroll-idle` on the
 * element that scrolled — the event's own target, or `document.scrollingElement` when the page
 * reports its own scroll — which `index.css` reads to paint the bar transparent, hover included,
 * since only the next scroll brings a bar back.
 *
 * One listener, delegated to the document in the capture phase, because a scroll event does not
 * reach the document by bubbling and a hook per container would mean an edit per screen. Timers are
 * per element, so one element going quiet never clears another's; the returned function takes the
 * listener away and clears every timer still waiting.
 */
export function startScrollQuiet(doc: Document = document): () => void {
  // One timer per element, and one list of the timers still waiting: a WeakMap cannot be walked
  // when the rule stops, and a timer that has fired or been replaced is let go of as it goes.
  const quiet = new WeakMap<Element, ReturnType<typeof setTimeout>>()
  const waiting = new Set<ReturnType<typeof setTimeout>>()

  const forget = (timer: ReturnType<typeof setTimeout> | undefined) => {
    if (timer === undefined) return
    clearTimeout(timer)
    waiting.delete(timer)
  }

  const onScroll = (event: Event) => {
    const scrolled = event.target instanceof Element ? event.target : doc.scrollingElement
    if (!scrolled) return
    scrolled.removeAttribute(IDLE)
    forget(quiet.get(scrolled))
    const timer = setTimeout(() => {
      waiting.delete(timer)
      quiet.delete(scrolled)
      scrolled.setAttribute(IDLE, "")
    }, SCROLL_IDLE_MS)
    quiet.set(scrolled, timer)
    waiting.add(timer)
  }

  doc.addEventListener("scroll", onScroll, { capture: true, passive: true })
  return () => {
    doc.removeEventListener("scroll", onScroll, { capture: true })
    for (const timer of waiting) clearTimeout(timer)
    waiting.clear()
  }
}
