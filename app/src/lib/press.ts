/**
 * Every tap answers at once: the control under the finger takes Material 3's pressed state layer,
 * its own content colour at 10% over its surface, sinks a few pixels into the page, and keeps both
 * long enough to be seen. One listener on the document draws it for every button, link, row and tab,
 * so no control has to remember to.
 *
 * The layer is drawn on the control itself (`[data-pressed]` in `src/index.css`), never in an overlay
 * beside it: a tap that changes the page is captured in the old page's snapshot with its layer on,
 * so the reader sees the row they pressed lit while the next page draws, rather than a still page.
 */
import { HOLD_SLOP_PX } from "@/lib/press-hold"
import { REDUCED_FADE_MS, reducedMotion } from "@/lib/motion"

/** How long a resting finger waits before it lights, so a scroll that starts on a row doesn't flash it: Android's tap timeout. */
export const PRESS_DELAY_MS = 100
/** The least time a press stays lit once it shows, so a quick tap is seen: Material Web's `MINIMUM_PRESS_MS`. */
export const PRESS_MIN_MS = 225
/** How long the layer takes to fade once the press ends: Material Web's release transition. */
export const PRESS_FADE_MS = 375

/** How far a pressed control's longer sides sink in, so a big row and a small button feel alike. */
export const PRESS_SINK_PX = 3
/** The most a small control shrinks as it sinks. */
export const PRESS_MIN_SCALE = 0.94
/** How long a control takes to sink in, and to come back out once the press ends. */
export const PRESS_SINK_MS = 100
export const PRESS_RISE_MS = 200

/** What a press lights: the closest of these to the finger. */
const TAPPABLE = [
  "button",
  "a[href]",
  "summary",
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  "label",
  "[data-press]",
].join(",")

/** What a press never lights: a field the finger is typing in or selecting from, and an opt-out. */
const TYPED =
  "input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=file]), textarea, select, [contenteditable]:not([contenteditable=false])"
const OFF = '[data-press="off"], :disabled, [aria-disabled="true"], [data-disabled], [inert]'

/** The control a press on `target` lights, if any. */
export function pressTarget(target: EventTarget | null): HTMLElement | undefined {
  if (!(target instanceof Element)) return undefined
  if (target.closest(TYPED)) return undefined
  const el = target.closest<HTMLElement>(TAPPABLE)
  if (!el || el.matches(OFF) || el.closest('[data-press="off"]')) return undefined
  // A label lights only where pressing it flips what it names; a field's label just focuses it.
  const control = el.tagName === "LABEL" && (el as HTMLLabelElement).control
  if (control === false) return el
  if (!control || control.matches(OFF)) return undefined
  return /^(checkbox|radio|file)$/.test((control as HTMLInputElement).type ?? "") ? el : undefined
}

type Lit = {
  el: HTMLElement
  since: number
  fade?: Animation
  sink?: Animation
  rise?: Animation
  /** The control's own scale before the press, and the scale it sinks to, as `scale` values. */
  rest?: string
  sunk?: string
  timer?: number
}

/**
 * The scale a control sinks to: its longer sides move in by `PRESS_SINK_PX`, never past the
 * minimum. One scale for both axes, so its words keep their shape; its shorter sides move less.
 */
export function sinkScale(width: number, height: number): number {
  const size = Math.max(width, height)
  if (size <= 0) return 1
  return Math.max(PRESS_MIN_SCALE, 1 - (PRESS_SINK_PX * 2) / size)
}

/** A computed `scale` as its two factors: `none` is 1, and one factor stands for both. */
export function scaleFactors(value: string): [number, number] {
  const parts = value
    .trim()
    .split(/\s+/)
    .map((part) => (part.endsWith("%") ? parseFloat(part) / 100 : parseFloat(part)))
  const x = Number.isFinite(parts[0]) ? parts[0] : 1
  const y = Number.isFinite(parts[1]) ? parts[1] : x
  return [x, y]
}

/** An easing token from `src/index.css`, so a press moves on the same curves as everything else. */
function ease(token: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || fallback
}

/**
 * Sinks `one` into the page. It animates the `scale` property, which composes with a control's own
 * `transform`, rather than setting a transition that would replace the control's own. A tap that
 * already lifted sinks at once: its click may take the page's snapshot on the next frame, and a
 * snapshot keeps whatever depth the control has then. An inline box (a link inside a sentence)
 * can't scale, and reduced motion keeps every control still. A control with a scale of its own (the
 * open face, a lit Roster row) sinks from it and comes back to it.
 */
function sink(one: Lit, instant: boolean) {
  if (reducedMotion() || !one.el.animate) return
  const style = getComputedStyle(one.el)
  if (style.display === "inline") return
  const { width, height } = one.el.getBoundingClientRect()
  const depth = sinkScale(width, height)
  if (depth === 1) return
  const [x, y] = scaleFactors(style.scale)
  one.rest = `${x} ${y}`
  one.sunk = `${x * depth} ${y * depth}`
  one.sink = one.el.animate([{ scale: one.rest }, { scale: one.sunk }], {
    duration: instant ? 0 : PRESS_SINK_MS,
    easing: ease("--ease-standard", "cubic-bezier(0.2, 0, 0, 1)"),
    fill: "forwards",
  })
}

/** Brings `one` back out of the page as its layer fades. */
function rise(one: Lit) {
  if (!one.sink || !one.rest || !one.sunk) return
  one.rise = one.el.animate([{ scale: one.sunk }, { scale: one.rest }], {
    duration: PRESS_RISE_MS,
    easing: ease("--ease-emphasized-decelerate", "cubic-bezier(0.05, 0.7, 0.1, 1)"),
    fill: "forwards",
  })
}

let lit: Lit | undefined

/** Lights `el` now, taking the layer from whatever was lit before. */
function light(el: HTMLElement, instant = false) {
  if (lit && lit.el !== el) dropNow(lit)
  if (lit?.el === el) {
    window.clearTimeout(lit.timer)
    lit.fade?.cancel()
    lit.rise?.cancel()
    lit.fade = lit.rise = undefined
  } else {
    lit = { el, since: performance.now() }
    sink(lit, instant)
  }
  el.setAttribute("data-pressed", "")
}

function dropNow(one: Lit) {
  window.clearTimeout(one.timer)
  one.fade?.cancel()
  one.sink?.cancel()
  one.rise?.cancel()
  one.el.removeAttribute("data-pressed")
  if (lit === one) lit = undefined
}

/** Ends the press on what is lit: after its minimum, the layer fades out as the control rises. */
function release() {
  const one = lit
  if (!one) return
  const fade = () => {
    if (lit !== one) return
    rise(one)
    const ms = reducedMotion() ? REDUCED_FADE_MS : PRESS_FADE_MS
    const run = one.el.animate?.([{ "--press-alpha": "10%" }, { "--press-alpha": "0%" }], {
      duration: ms,
      easing: "linear",
      fill: "forwards",
    })
    if (!run) return dropNow(one)
    one.fade = run
    run.finished.then(
      () => {
        if (lit === one && one.fade === run) dropNow(one)
      },
      () => undefined,
    )
  }
  const left = PRESS_MIN_MS - (performance.now() - one.since)
  if (left > 0) one.timer = window.setTimeout(fade, left)
  else fade()
}

/** The finger down now, before it lights. */
let down: { id: number; x: number; y: number; el: HTMLElement; timer?: number } | undefined

function forget() {
  if (down) window.clearTimeout(down.timer)
  down = undefined
}

function onDown(event: PointerEvent) {
  if (!event.isPrimary || event.button > 0) return
  forget()
  const el = pressTarget(event.target)
  if (!el) return
  if (event.pointerType !== "touch") {
    light(el)
    down = { id: event.pointerId, x: event.clientX, y: event.clientY, el }
    return
  }
  const press = { id: event.pointerId, x: event.clientX, y: event.clientY, el, timer: 0 }
  press.timer = window.setTimeout(() => {
    if (down === press) light(el)
  }, PRESS_DELAY_MS)
  down = press
}

function onMove(event: PointerEvent) {
  if (!down || event.pointerId !== down.id) return
  if (Math.hypot(event.clientX - down.x, event.clientY - down.y) <= HOLD_SLOP_PX) return
  const el = down.el
  forget()
  if (lit?.el === el) release()
}

function onUp(event: PointerEvent) {
  if (!down || event.pointerId !== down.id) return
  const el = down.el
  forget()
  // A quick tap lifts before the delay: it lights as it lifts, before its click runs.
  if (lit?.el !== el && el.isConnected) light(el, true)
  release()
}

function onCancel(event: PointerEvent) {
  if (!down || event.pointerId !== down.id) return
  const el = down.el
  forget()
  if (lit?.el === el) release()
}

/** A click with no pointer behind it (Enter or Space on a focused control) flashes the layer too. */
function onClick(event: MouseEvent) {
  if (event.detail !== 0 || down) return
  const el = pressTarget(event.target)
  if (!el) return
  light(el, true)
  release()
}

let installed = false

/** Starts drawing the pressed state for every tap in the document. Safe to call more than once. */
export function watchPresses(doc: Document = document) {
  if (installed) return
  installed = true
  const opts = { capture: true, passive: true }
  doc.addEventListener("pointerdown", onDown, opts)
  doc.addEventListener("pointermove", onMove, opts)
  doc.addEventListener("pointerup", onUp, opts)
  doc.addEventListener("pointercancel", onCancel, opts)
  doc.addEventListener("click", onClick, opts)
}
