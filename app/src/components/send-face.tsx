/**
 * The send button that is a bot. A tap sends to it; a hold fans the other bots out in rings round
 * it, and letting go on one picks that one. Before any bot was ever picked it is a plain arrow, and
 * its first tap opens the fan.
 *
 * The fan is a menu to a keyboard and a screen reader: Up opens it from the button, the arrows walk
 * the rings, a letter jumps to a name, Enter picks and Escape puts the focus back on the button.
 */
import { ArrowUpIcon } from "lucide-react"
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react"

import { keyboardClick } from "@/lib/keyboard-click"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"

/**
 * A quarter circle up and left of the button: the nearest ring holds the most recent bots, and each
 * ring further out holds more. Three rings hold fifteen.
 */
const RINGS = [
  { r: 80, n: 3 },
  { r: 136, n: 5 },
  { r: 192, n: 7 },
]
const SEATS = RINGS.reduce((n, ring) => n + ring.n, 0)
/** The fan opens on its two nearest rings; the last seat opens the rest. */
const FIRST_SEATS = RINGS[0].n + RINGS[1].n

/** How long a press on the button is held before the fan opens. */
const HOLD_MS = 400
/** How long the finger rests on "+5" before the rest come out. */
const REST_MS = 350
/** How far a face rises toward you when the finger is on it, and its neighbours with it. */
const LIFT = 14
/** A face within this many pixels of the finger is the one it is on. */
const REACH = 34
/** A finger that moved less than this since the rest came out hasn't chosen the face now under it. */
const SETTLE = 16

/** Which ring a seat is on, and its angle. */
function seatOf(i: number) {
  let at = i
  for (const [ring, { r, n }] of RINGS.entries()) {
    if (at < n) {
      // Each ring sits a little inside the quarter, so no face crowds the screen's edge or the box.
      const angle = Math.PI / 2 + 0.06 + (at / (n - 1)) * (Math.PI / 2 - 0.3)
      return { ring, angle, x: Math.cos(angle) * r, y: -Math.sin(angle) * r }
    }
    at -= n
  }
  return { ring: 0, angle: 0, x: 0, y: 0 }
}

/** The seat an arrow key goes to: left and right along the rings, up and down between them. */
function seatToward(from: number, key: string, total: number) {
  if (key === "ArrowLeft") return Math.min(from + 1, total - 1)
  if (key === "ArrowRight") return Math.max(from - 1, 0)
  if (key === "Home") return 0
  if (key === "End") return total - 1
  if (key !== "ArrowUp" && key !== "ArrowDown") return undefined
  const { ring, angle } = seatOf(from)
  const to = ring + (key === "ArrowUp" ? 1 : -1)
  let best = from
  let gap = Infinity
  for (let i = 0; i < total; i++) {
    const seat = seatOf(i)
    if (seat.ring !== to || Math.abs(seat.angle - angle) >= gap) continue
    gap = Math.abs(seat.angle - angle)
    best = i
  }
  return best
}

const away = (b: Bot | undefined) => b?.presence === "offline"

/** Each face's lift for a finger on `on`: the face itself fully, its ring neighbours a little. */
function liftOf(i: number, on: number | null, shown: Bot[]) {
  if (on === null) return 0
  // An offline bot can't be picked: under the finger it sinks rather than rises.
  if (i === on) return away(shown[i]) ? -0.5 : 1
  if (away(shown[on])) return 0
  const a = seatOf(i)
  const b = seatOf(on)
  return Math.hypot(a.x - b.x, a.y - b.y) < 70 ? 0.3 : 0
}

const FACE =
  "absolute inset-0 inline-flex items-center justify-center rounded-full outline-none transition-[transform,opacity] duration-(--dur-medium1) ease-(--ease-emphasized-decelerate) motion-reduce:transition-none"

export function SendFace({
  bot,
  fan,
  typed,
  open,
  onOpen,
  onPick,
  onEvery,
  ask,
  startOver,
  startWhole = false,
}: {
  /** The bot a tap sends to; none before the reader has ever picked one. */
  bot?: Bot
  /** The other bots, most recent first. With none, there is nothing to hold for. */
  fan: Bot[]
  typed: boolean
  open: boolean
  onOpen: (open: boolean) => void
  onPick: (bot: Bot) => void
  /** Opens the whole list, where there are more bots than the rings have seats. */
  onEvery?: () => void
  /** What the fan is for, said over it until a face is lit: "Send to…", "Talk to…". */
  ask?: string
  /** The bot under the finger as a story opens. */
  startOver?: string
  /** Every ring is out as a story opens. */
  startWhole?: boolean
}) {
  const [whole, setWhole] = useState(startWhole)
  const cap = whole ? SEATS : FIRST_SEATS
  const shown = fan.length > cap ? fan.slice(0, cap - 1) : fan
  const more = fan.length - shown.length
  const seats = shown.length + (more ? 1 : 0)
  const [on, setOn] = useState<number | null>(() => {
    const at = shown.findIndex((b) => b.id === startOver)
    return at < 0 ? null : at
  })
  // How many faces have sprung out: they start on the button, the rest on the seat that held them.
  const [out, setOut] = useState(0)
  const [byKey, setByKey] = useState(false)
  const centre = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const faces = useRef<(HTMLButtonElement | null)[]>([])
  const timer = useRef<number | undefined>(undefined)
  /** The hold that opened the fan ends in a click on the button, which must not send. */
  const held = useRef(false)
  /** Where the finger was as the rest came out. */
  const settled = useRef<{ x: number; y: number } | undefined>(undefined)
  const finger = useRef<{ x: number; y: number } | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => setOut(seats))
    return () => cancelAnimationFrame(id)
  }, [open, seats])
  useEffect(() => {
    if (open && byKey && on !== null) faces.current[on]?.focus()
  }, [open, byKey, on, seats])

  const show = (key = false) => {
    if (!fan.length) return
    setByKey(key)
    setOn(key ? 0 : null)
    onOpen(true)
  }
  const close = () => {
    onOpen(false)
    setWhole(false)
    setOut(0)
    setOn(null)
    settled.current = undefined
    if (byKey) button.current?.focus()
    setByKey(false)
  }
  const pick = (i: number) => {
    if (i < shown.length) {
      if (away(shown[i])) return
      close()
      onPick(shown[i])
    } else if (whole) {
      close()
      onEvery?.()
    } else {
      settled.current = finger.current
      setWhole(true)
      if (!byKey) setOn(null)
    }
  }
  /** The seat nearest the finger, if any is within reach. */
  const nearest = (x: number, y: number) => {
    const from = settled.current
    if (from && Math.hypot(x - from.x, y - from.y) < SETTLE) return null
    settled.current = undefined
    const box = centre.current?.getBoundingClientRect()
    if (!box) return null
    const dx = x - (box.left + box.width / 2)
    const dy = y - (box.top + box.height / 2)
    let best: number | null = null
    let bestD = REACH
    for (let i = 0; i < seats; i++) {
      const p = seatOf(i)
      const d = Math.hypot(dx - p.x, dy - p.y)
      if (d >= bestD) continue
      bestD = d
      best = i
    }
    return best
  }
  // While the fan is out, the finger (or a mouse, held or not) is followed anywhere on the page.
  useEffect(() => {
    if (!open) return
    const move = (e: PointerEvent) => {
      finger.current = { x: e.clientX, y: e.clientY }
      setByKey(false)
      setOn(nearest(e.clientX, e.clientY))
    }
    const up = (e: PointerEvent) => {
      finger.current = { x: e.clientX, y: e.clientY }
      const at = nearest(e.clientX, e.clientY)
      if (at !== null) return pick(at)
      // Let go on the button, or on the seat the rest came out of, and the fan stays to be tapped.
      if (settled.current || button.current?.contains(e.target as Node)) return
      close()
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
  })
  const resting = open && !byKey && !whole && more > 0 && on === shown.length
  useEffect(() => {
    if (!resting) return
    const id = window.setTimeout(() => {
      settled.current = finger.current
      setWhole(true)
      setOn(null)
    }, REST_MS)
    return () => window.clearTimeout(id)
  }, [resting])

  const keys = (e: ReactKeyboardEvent) => {
    if (!open) {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
      e.preventDefault()
      show(true)
      return
    }
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    const named =
      e.key.length === 1 && e.key !== " "
        ? shown.findIndex((b) => b.name.toLowerCase().startsWith(e.key.toLowerCase()))
        : -1
    const to = named >= 0 ? named : seatToward(on ?? 0, e.key, seats)
    if (to === undefined) return
    e.preventDefault()
    setByKey(true)
    setOn(to)
  }

  const lit = on === null ? undefined : shown[on]
  const place = (i: number, up: number) => {
    // A face not out yet waits on the button, or on the "+5" it comes out of.
    const base = out >= FIRST_SEATS ? FIRST_SEATS - 1 : 0
    const waits = i >= out
    const seat = waits && !base ? { x: 0, y: 0 } : seatOf(waits ? base : i)
    return {
      // A lifted face rises toward the reader: up the screen, a touch larger, on top.
      transform: `translate(${seat.x}px, ${seat.y - up * LIFT}px) scale(${waits ? 0.4 : 1 + up * 0.3})`,
      opacity: waits ? 0 : 1,
      zIndex: i === on ? 30 : 20,
      transitionDelay: !waits && on === null ? `${(whole ? Math.max(0, i - 7) : i) * 18}ms` : "0ms",
    }
  }
  const top = RINGS[seatOf(Math.max(seats, 1) - 1).ring].r
  const offline = away(bot)

  return (
    <span
      ref={centre}
      onKeyDown={keys}
      className="relative inline-flex size-11 shrink-0 touch-none select-none"
    >
      {/* A press beside the fan puts it away, and never opens the row under it. */}
      {open && <span aria-hidden className="fixed inset-0 z-10" />}
      {open && ask && on === null && (
        // Above the fan's outer ring, clear of every face.
        <span
          aria-hidden
          style={{ bottom: `${top + 52}px` }}
          className="m-fade absolute right-0 z-40 rounded-full bg-foreground px-3 py-1 text-xs font-semibold whitespace-nowrap text-background"
        >
          {ask}
        </span>
      )}
      {open && (
        <span role="menu" aria-label={ask ?? "Send to…"} className="absolute inset-0">
          {shown.map((b, i) => (
            <button
              key={b.id}
              ref={(el) => {
                faces.current[i] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={away(b) || undefined}
              aria-label={away(b) ? `${b.name}, offline` : b.name}
              onClick={(e) => {
                // A pointer's lift already picked; a key's or a screen reader's click has none.
                if (keyboardClick(e)) pick(i)
              }}
              style={place(i, liftOf(i, on, shown))}
              className={FACE}
            >
              <span
                className={cn(
                  "inline-flex rounded-full bg-background ring-2 transition-shadow duration-(--dur-short4)",
                  i === on ? "shadow-xl" : "shadow-md",
                  i === on && byKey ? "ring-ring" : "ring-background",
                )}
              >
                <CoinFace coin={b} size={40} cue={false} state={away(b) ? "offline" : undefined} />
              </span>
            </button>
          ))}
          {more > 0 && (
            <button
              key="more"
              ref={(el) => {
                faces.current[shown.length] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-label={`${more} more bots`}
              onClick={(e) => {
                if (keyboardClick(e)) pick(shown.length)
              }}
              style={place(shown.length, on === shown.length ? 1 : 0)}
              className={FACE}
            >
              <span
                className={cn(
                  "inline-flex size-10 items-center justify-center rounded-full bg-background text-xs font-semibold shadow-md ring-2",
                  on === shown.length && byKey ? "ring-ring" : "ring-background",
                )}
              >
                +{more}
              </span>
            </button>
          )}
        </span>
      )}
      {open && lit && on !== null && (
        // The name rides over the lifted face, above every other face in the fan.
        <span
          key={lit.id}
          aria-hidden
          style={{
            transform: `translate(calc(${seatOf(on).x}px - 50% + 22px), ${seatOf(on).y - LIFT - 44}px)`,
          }}
          className={cn(
            "m-fade pointer-events-none absolute top-0 left-0 z-40 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
            away(lit)
              ? "bg-muted text-muted-foreground ring-1 ring-border"
              : "bg-foreground text-background",
          )}
        >
          {away(lit) ? `${lit.name} · offline` : lit.name}
        </span>
      )}
      <button
        ref={button}
        type={bot ? "submit" : "button"}
        aria-label={
          bot
            ? `Send to ${bot.name}${offline ? ", offline" : ""}${fan.length ? ". Hold for another bot" : ""}`
            : "Send to…"
        }
        aria-haspopup={fan.length ? "menu" : undefined}
        aria-expanded={fan.length ? open : undefined}
        aria-keyshortcuts={fan.length ? "ArrowUp" : undefined}
        aria-disabled={offline || undefined}
        onPointerDown={() => {
          held.current = false
          window.clearTimeout(timer.current)
          if (!bot || open) return
          timer.current = window.setTimeout(() => {
            held.current = true
            show()
          }, HOLD_MS)
        }}
        onPointerUp={() => window.clearTimeout(timer.current)}
        onPointerCancel={() => window.clearTimeout(timer.current)}
        onContextMenu={(e) => {
          e.preventDefault()
          if (!open) show()
        }}
        onClick={(e) => {
          if (held.current) {
            held.current = false
            e.preventDefault()
          } else if (open) {
            e.preventDefault()
            close()
          } else if (!bot) show(keyboardClick(e))
          else if (offline) e.preventDefault()
        }}
        className={cn(
          "relative z-10 inline-flex size-11 items-center justify-center rounded-full transition-[opacity,transform] duration-(--dur-short4) focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          bot
            ? cn(!typed && !open && "opacity-60 grayscale", open && "scale-90")
            : typed
              ? "bg-foreground text-background"
              : "bg-muted-foreground/25 text-background",
        )}
      >
        {bot ? (
          <>
            <CoinFace
              coin={bot}
              size={38}
              cue={false}
              state={offline ? "offline" : undefined}
              className={cn(typed && !offline && "-translate-x-0.5 -translate-y-0.5")}
            />
            {typed && !offline && (
              // Inside the button's own edge, so it stays clear of the box's rounded corner.
              <span className="absolute right-1 bottom-1.5 inline-flex size-4 items-center justify-center rounded-full bg-foreground text-background ring-2 ring-muted">
                <ArrowUpIcon className="size-2.5" strokeWidth={3} />
              </span>
            )}
          </>
        ) : (
          <ArrowUpIcon className="size-5" />
        )}
      </button>
      {bot && fan.length > 0 && !open && (
        // A screen reader's finger can't hold and slide, so it gets the fan as a button of its own.
        <button type="button" tabIndex={-1} onClick={() => show(true)} className="sr-only">
          Choose another bot
        </button>
      )}
    </span>
  )
}
