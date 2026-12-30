import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react"

import { Markdown } from "@/components/chat/markdown"
import { THOUGHT_CAP } from "@/lib/layout"
import type { RunPart } from "@/lib/thinking"

/**
 * One stretch of a reply's thinking, as the work row's list draws it (ADR 0202, ADR 0217): its words
 * up to `THOUGHT_CAP`, and the rest of them behind a tap — no control, no count, no sentence saying
 * they are there. A thought holding more than the cap closes on a shadow at its bottom edge, the
 * sheet's own colour fading over the words it keeps, and the whole thought is what opens it: one tap
 * reads it all, one tap puts it back.
 *
 * A row whose list holds no call has nothing the thought could bury, so its thought reads whole: no
 * cap, no shadow, no tap and nothing to expand (ADR 0227). `whole` is the row's own fact — it holds
 * no call — handed down rather than measured here.
 *
 * The box is measured rather than assumed, because only the browser knows what a line of this thought
 * comes to: the words stand in their own element, unclipped, so its height is the whole of the
 * thought at any width. A thought that fits the cap is no target at all — no tap, no tab stop, no
 * shadow — and one that grows past it while it streams gains all three. A whole thought is measured
 * by nothing, since nothing of it is clipped.
 *
 * The list is the only place a thought reads: the thread's row names the thinking it holds and
 * opens here.
 */
export const ThoughtItem = memo(function ThoughtItem({
  run,
  whole = false,
}: {
  run: RunPart
  /** The list holds no call, so the thought is all of it: nothing caps it (ADR 0227). */
  whole?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [more, setMore] = useState(false)
  const words = useRef<HTMLDivElement>(null)
  // Measured before the paint, so a thought that does not fit is never drawn whole for a frame: an
  // observer's first report arrives after it, which is too late for the shadow.
  useLayoutEffect(() => {
    if (whole) return
    const box = words.current
    if (box) setMore(box.offsetHeight > THOUGHT_CAP)
  }, [run.text, whole])
  useLayoutEffect(() => {
    const box = words.current
    if (!box || whole) return
    // The width these words wrap at moves with the sheet and the phone, and the thought is a line
    // taller or shorter for it — watched once, while the sheet is open, rather than rebuilt per delta.
    const observer = new ResizeObserver(() => setMore(box.offsetHeight > THOUGHT_CAP))
    observer.observe(box)
    return () => observer.disconnect()
  }, [whole])
  // A whole thought hides nothing, so it is no target: the cap's own state is what makes one.
  const openable = more && !whole
  // A link in the thinking is still a link, and words being selected are being read: a tap that
  // belongs to either of those is not a tap on the cap.
  const tapped = (event: MouseEvent) => {
    if (!openable || (event.target as HTMLElement).closest("a")) return
    if (!(window.getSelection()?.isCollapsed ?? true)) return
    setOpen((was) => !was)
  }
  // A link inside a capped thought is clipped out of sight, and a keyboard would still tab to it: the
  // thought opens under it instead, so what the reader reaches is what the reader can see.
  const reached = (event: FocusEvent) => {
    if (openable && !open && event.target !== event.currentTarget) setOpen(true)
  }
  // The keys belong to the thought only while it is the thing focused: a link inside it is its own
  // control, and Enter there is the link's, not the cap's.
  const pressed = (event: KeyboardEvent) => {
    if (!openable || event.target !== event.currentTarget) return
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    setOpen((was) => !was)
  }
  return (
    <div
      data-slot="thought-item"
      role={openable ? "button" : undefined}
      tabIndex={openable ? 0 : undefined}
      aria-expanded={openable ? open : undefined}
      // The thought's own words are its name everywhere else; as a target they would be a paragraph
      // announced as a button, so the state is said in four words and the words read under it.
      aria-label={
        openable ? (open ? "Show less of the thought" : "Show all of the thought") : undefined
      }
      className="flex min-w-0 flex-1 flex-col py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      onClick={openable ? tapped : undefined}
      onFocus={openable ? reached : undefined}
      onKeyDown={openable ? pressed : undefined}
    >
      {/* The cap and the shadow live on the words' own box, so what is measured against it and what
          is clipped by it are the same box: the row's padding never eats a line of the thought. */}
      <div
        className={open || whole ? "relative" : "relative overflow-hidden"}
        style={open || whole ? undefined : { maxHeight: THOUGHT_CAP }}
      >
        <div ref={words}>
          <Markdown className="text-sm leading-relaxed text-muted-foreground">{run.text}</Markdown>
        </div>
        {openable && !open && (
          <div
            aria-hidden
            data-slot="thought-more"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-popover from-40% via-popover/85 to-transparent"
          />
        )}
      </div>
    </div>
  )
})
