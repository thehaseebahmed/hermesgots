/**
 * How hard the bot thinks, as a slider through a signal in the bot's colour: calm bars on the left,
 * restless ones on the right, and a slim thumb that follows the finger and settles on the nearest
 * level. The bars stir while the level changes and then hold still, as a tank's water does; under
 * reduced motion they never move.
 *
 * Adapted from Effort Slider by Emirhan Albayrak (MIT),
 * https://21st.dev/@emiralbayrak038/components/effort-slider
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from "react"

import { tick } from "@/lib/corners"
import { reducedMotion } from "@/lib/motion"
import { play } from "@/lib/sounds"
import { EFFORT_WORDS, THINKING_LEVELS, type Thinking } from "@/lib/thinking-level"
import { cn } from "@/lib/utils"

const TOP = THINKING_LEVELS.length - 1

/** How the signal is drawn, in px: in a sheet, and in the popup of a wider screen. */
const SIZES = {
  sheet: {
    bars: 46,
    /** The signal's height, and the least and most a lit bar stands. */
    tall: 64,
    low: 9,
    high: 50,
    /** A bar's width, and its height while unlit: a dot. */
    thick: 3.5,
    /** How near the thumb a bar gives way to it. */
    clearing: 13,
  },
  popup: { bars: 34, tall: 36, low: 5, high: 28, thick: 3, clearing: 10 },
}

/** How long the thumb takes to settle (`--dur-short4`), and how fast the signal calms after it. */
const SETTLE_MS = 200
const CALM = 5
/** Close to `--ease-emphasized-decelerate`, for a move drawn by hand. */
const decelerate = (t: number) => 1 - (1 - t) ** 4

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** Holds the thumb back near a stop, so each is felt on the way past. */
function magnet(place: number) {
  const near = Math.round(place)
  const off = place - near
  return near + Math.sign(off) * (Math.abs(off) * 2) ** 1.7 * 0.5
}

export function ThinkingSlider({
  ref,
  level,
  own,
  compact,
  onPick,
}: {
  ref?: Ref<HTMLDivElement>
  level: Thinking
  /** The bot's own level, ringed under the track. */
  own: Thinking
  /** Draws it at the popup's size. */
  compact?: boolean
  onPick: (level: Thinking) => void
}) {
  const size = SIZES[compact ? "popup" : "sheet"]
  const at = THINKING_LEVELS.indexOf(level)
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)
  const bars = useRef<(SVGRectElement | null)[]>([])
  /** Where the thumb is, in levels, the signal's own clock, and how stirred up it is, 0 to 1. */
  const signal = useRef({ place: at, clock: 0, stir: 0 })
  /** The move that settles the thumb, where one is under way. */
  const glide = useRef<{ from: number; since: number } | undefined>(undefined)
  const frame = useRef(0)
  const goal = useRef(at)
  const drag = useRef<{ id: number; x: number; grab: number } | undefined>(undefined)
  const [dragging, setDragging] = useState(false)

  const draw = () => {
    const { place, clock } = signal.current
    const share = place / TOP
    const wide = track.current?.clientWidth ?? 0
    if (thumb.current) thumb.current.style.left = `${share * 100}%`
    bars.current.forEach((bar, i) => {
      if (!bar) return
      const u = (i + 0.5) / size.bars
      const lit = u <= share
      const wave = 0.5 + 0.5 * Math.sin(i * 0.62 - clock * 2.4) * Math.cos(i * 0.21 + clock * 1.3)
      const jitter = 0.5 + 0.5 * Math.sin(i * 2.9 + clock * 5.1)
      const energy = clamp(share, 0, 1) * (0.35 + 0.65 * u)
      const reach = (wave * 0.66 + jitter * 0.34) * (0.3 + energy * 0.7)
      const height = lit ? size.low + reach * size.high : size.thick
      const near = Math.abs(u - share) * wide < size.clearing
      bar.setAttribute("y", ((size.tall - height) / 2).toFixed(2))
      bar.setAttribute("height", height.toFixed(2))
      bar.style.fill = lit ? "var(--hub)" : "var(--foreground)"
      bar.style.opacity = near ? "0" : lit ? String(0.5 + 0.5 * u) : "0.16"
    })
  }

  const run = () => {
    cancelAnimationFrame(frame.current)
    let last = performance.now()
    const step = (now: number) => {
      const dt = clamp((now - last) / 1000, 0, 0.032)
      last = now
      const s = signal.current
      if (glide.current) {
        const t = clamp((now - glide.current.since) / SETTLE_MS, 0, 1)
        s.place = glide.current.from + (goal.current - glide.current.from) * decelerate(t)
        if (t === 1) glide.current = undefined
      }
      s.clock += dt * s.stir * (1.5 + clamp(s.place / TOP, 0, 1) * 3)
      s.stir *= Math.exp(-dt * CALM)
      draw()
      if (glide.current || s.stir > 0.01) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }
  /** Brings the thumb to the level picked, from wherever it is. */
  const settle = () => {
    if (reducedMotion()) {
      signal.current.place = goal.current
      draw()
      return
    }
    glide.current = { from: signal.current.place, since: performance.now() }
    signal.current.stir = 1
    run()
  }

  const pick = (i: number) => {
    if (i === goal.current) return
    goal.current = i
    tick()
    play("step")
    onPick(THINKING_LEVELS[i])
  }
  const placeOf = (x: number) => {
    const box = track.current?.getBoundingClientRect()
    return box?.width ? ((x - box.left) / box.width) * TOP : signal.current.place
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const place = placeOf(e.clientX)
    const off = place - signal.current.place
    // On the thumb it is picked up where it is; anywhere else, the thumb goes to the press.
    if (Math.abs(off) < 0.5) {
      drag.current = { id: e.pointerId, x: e.clientX, grab: off }
      glide.current = undefined
      setDragging(true)
    } else pick(clamp(Math.round(place), 0, TOP))
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const held = (drag.current ??= { id: e.pointerId, x: e.clientX, grab: 0 })
    if (held.id !== e.pointerId || e.clientX === held.x) return
    held.x = e.clientX
    setDragging(true)
    glide.current = undefined
    const place = clamp(placeOf(e.clientX) - held.grab, 0, TOP)
    const still = reducedMotion()
    signal.current = { ...signal.current, place: magnet(place), stir: still ? 0 : 1 }
    if (still) draw()
    else run()
    pick(Math.round(place))
  }
  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = undefined
    setDragging(false)
    settle()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const to = {
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      Home: 0,
      End: TOP,
    }[e.key]
    if (to === undefined) return
    e.preventDefault()
    pick(clamp(to, 0, TOP))
  }

  useEffect(() => {
    draw()
    return () => cancelAnimationFrame(frame.current)
    // `draw` reads refs and a size that is fixed while the card is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    goal.current = at
    if (!drag.current && signal.current.place !== at) settle()
    // Only a new level moves the thumb.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at])

  return (
    <div className="flex flex-col px-1 pb-1">
      {/* A native range only knows whole steps, and this thumb is followed between them. */}
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role */}
      <div
        ref={ref}
        // Its sheet would otherwise take a mouse drag for itself, and slide under a finger's.
        data-base-ui-swipe-ignore=""
        role="slider"
        tabIndex={0}
        aria-label="Effort"
        aria-valuemin={0}
        aria-valuemax={TOP}
        aria-valuenow={at}
        aria-valuetext={EFFORT_WORDS[level]}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={onKeyDown}
        className={cn(
          "group touch-pan-y py-1 outline-none select-none",
          dragging ? "cursor-grabbing" : "cursor-pointer",
        )}
      >
        <div ref={track} className={cn("relative mx-2", compact ? "h-11" : "h-[76px]")}>
          <svg
            aria-hidden
            width="100%"
            height={size.tall}
            className="absolute inset-x-0 top-1/2 -translate-y-1/2 overflow-visible"
          >
            {Array.from({ length: size.bars }, (_, i) => (
              <rect
                key={i}
                ref={(node) => {
                  bars.current[i] = node
                }}
                x={`${((i + 0.5) / size.bars) * 100}%`}
                width={size.thick}
                rx={size.thick / 2}
                transform={`translate(${-size.thick / 2} 0)`}
              />
            ))}
          </svg>
          <span ref={thumb} className="absolute top-1/2">
            <span
              className={cn(
                "absolute flex -translate-1/2 items-center justify-center rounded-full bg-foreground transition-transform duration-150 ease-out group-focus-visible:ring-3 group-focus-visible:ring-ring motion-reduce:transition-none",
                compact ? "h-9 w-2.5" : "h-[58px] w-3.5",
                dragging && "scale-x-115 scale-y-105",
              )}
            >
              <span
                className={cn("rounded-full bg-background", compact ? "h-3 w-[3px]" : "h-5 w-1")}
              />
            </span>
          </span>
        </div>
        <div aria-hidden className="relative mx-2 h-3">
          {THINKING_LEVELS.map((one, i) => (
            <span
              key={one}
              className={cn(
                "absolute top-1 size-[5px] -translate-x-1/2 rounded-full transition-colors duration-200",
                i === at ? "bg-foreground" : "bg-foreground/25",
                one === own && "outline-[1.5px] outline-offset-[2.5px] outline-foreground/30",
              )}
              style={{ left: `${(i / TOP) * 100}%` }}
            />
          ))}
        </div>
      </div>
      <div
        aria-hidden
        className={cn(
          "mt-1 flex justify-between text-muted-foreground",
          compact ? "text-xs font-medium" : "text-[13px]",
        )}
      >
        <span>Faster</span>
        <span>Deeper</span>
      </div>
    </div>
  )
}
