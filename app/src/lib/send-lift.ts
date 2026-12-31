/**
 * A sent message leaves the box it was typed in and lands in the chat as one move: the press keeps
 * where the box stood, the log claims it once for the row the send draws, and the row lifts from
 * there while the rows above glide up. A row nothing was pressed for (history, another device's
 * message) has nothing to claim, so it keeps still.
 */
import { pageMoving, REDUCED_FADE_MS, reducedMotion } from "./motion"

/** How long the lift takes: `--dur-medium2` in `src/index.css`. */
export const LIFT_MS = 300

/** How long a press waits for its row: a queued or room message is drawn once its host has it. */
const PRESS_KEPT_MS = 10_000

/** Past this the box has emptied and shrunk, so a row lifts from where it stands by then. */
const BOX_SETTLED_MS = 100

interface Press {
  chat: unknown
  words: string
  at: number
  box: Element
  from: DOMRect
}

let presses: Press[] = []

/** The box on screen a message is sent from: the last drawn, since a dialog's stands over a page's. */
const sendingBox = () => [...document.querySelectorAll('[data-slot="composer-box"]')].at(-1)

/** Keeps where the box stands as `words` are sent from it to `chat`. Called before the box empties. */
export function keepPress(chat: unknown, words: string) {
  const box = sendingBox()
  if (!box) return
  const press = { chat, words: words.trim(), at: performance.now(), box }
  presses.push({ ...press, from: box.getBoundingClientRect() })
}

/** Where the message saying `words` in `chat` lifts from, once; nothing where none was just sent. */
export function claimPress(chat: unknown, words: string): DOMRect | undefined {
  const now = performance.now()
  presses = presses.filter((one) => now - one.at < PRESS_KEPT_MS)
  const press = presses.find((one) => one.chat === chat && one.words === words.trim())
  if (!press) return undefined
  presses = presses.filter((one) => one !== press)
  const moved = now - press.at > BOX_SETTLED_MS && press.box.isConnected
  return moved ? press.box.getBoundingClientRect() : press.from
}

const liftEasing = () =>
  getComputedStyle(document.documentElement)
    .getPropertyValue("--ease-emphasized-decelerate")
    .trim() || "ease-out"

/** Moves `element` from `px` below its place back to it, on top of any glide it is still in. */
function glideUp(element: Element, px: number) {
  if (Math.abs(px) < 0.5) return
  element.animate([{ transform: `translateY(${px}px)` }, { transform: "translateY(0)" }], {
    duration: LIFT_MS,
    easing: liftEasing(),
    composite: "add",
  })
}

/**
 * Narrows the bubble from the box's width to its own. What is added to its width is added to its
 * padding too, so the words never wrap afresh on the way.
 */
function narrow(bubble: Element, from: DOMRect) {
  const { width, right } = bubble.getBoundingClientRect()
  const padding = Number.parseFloat(getComputedStyle(bubble).paddingRight) || 0
  const extra = Math.max(0, from.width - width)
  bubble.animate(
    [
      {
        width: `${width + extra}px`,
        maxWidth: "none",
        paddingRight: `${padding + extra}px`,
        transform: `translateX(${from.right - right}px)`,
      },
      {
        width: `${width}px`,
        maxWidth: "none",
        paddingRight: `${padding}px`,
        transform: "translateX(0)",
      },
    ],
    { duration: LIFT_MS, easing: liftEasing() },
  )
}

/** What a reader scrolls with. The `scroll` event can't tell theirs from the browser's own jumps. */
const SCROLL_INPUTS = ["wheel", "touchmove", "keydown"] as const

/**
 * Glides the log by however far its scroller jumps while the lift runs: a box that shrinks as it
 * empties, or a reply's first words, moves the end the log is pinned to under the moving rows. A
 * reader who starts to scroll takes over.
 */
function glideThroughJumps(log: Element, scroller: Element) {
  if (typeof ResizeObserver === "undefined") return
  let top = scroller.scrollTop
  const watch = new ResizeObserver(() => {
    const jumped = scroller.scrollTop - top
    top = scroller.scrollTop
    glideUp(log, jumped)
  })
  watch.observe(log)
  watch.observe(scroller)
  const stop = () => {
    watch.disconnect()
    for (const input of SCROLL_INPUTS) scroller.removeEventListener(input, stop)
  }
  for (const input of SCROLL_INPUTS) scroller.addEventListener(input, stop, { passive: true })
  window.setTimeout(stop, LIFT_MS)
}

/**
 * Lifts `row`, the message just drawn at the end of `log`, out of the box at `from`. `toEnd` brings
 * the log to it. A page change under way carries the message itself, so the row only takes its place.
 */
export function liftRow({
  log,
  row,
  from,
  toEnd,
}: {
  log: Element
  row: Element
  from: DOMRect
  toEnd: () => void
}) {
  const scroller = log.closest("main")
  const before = scroller?.scrollTop ?? 0
  toEnd()
  if (pageMoving()) return
  const bubble = row.querySelector('[data-slot="my-bubble"]')
  if (reducedMotion()) {
    ;(bubble ?? row).animate([{ opacity: 0 }, { opacity: 1 }], REDUCED_FADE_MS)
    return
  }
  const jumped = (scroller?.scrollTop ?? 0) - before
  // Brought from further up than a screenful, the rows between were never seen: only the message moves.
  const glide = scroller && Math.abs(jumped) <= scroller.clientHeight ? jumped : 0
  const rise = from.top - row.getBoundingClientRect().top - glide
  if (bubble) narrow(bubble, from)
  glideUp(row, rise)
  glideUp(log, glide)
  if (scroller) glideThroughJumps(log, scroller)
}
