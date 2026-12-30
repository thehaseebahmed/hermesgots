/**
 * A provider account as a tank: the level is what is left, and the bots that run on the account
 * float in it. The water moves when the level does, or when the tank is pressed, and then settles.
 * An empty one says when it is back: its bots have hopped to the tank they fall back to, or sleep on
 * its floor where they have none. Under reduced motion everything is simply where it is.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react"

import type { Standing } from "@/lib/provider-usage"
import { reducedMotion } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { botById, type Bot } from "./bots"
import type { FaceState } from "./coin"
import { CoinFace } from "./coin-face"

/** Nine colours that tell apart side by side: the theme's five, and four mixed from them. */
const COLOURS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "color-mix(in oklab, var(--chart-2), var(--chart-4))",
  "color-mix(in oklab, var(--chart-1), var(--chart-2))",
  "color-mix(in oklab, var(--chart-3), var(--chart-5))",
  "var(--muted-foreground)",
]

/** The providers whose colour is chosen, by its place in the nine; any other takes one by its id. */
const TINTS: Record<string, number> = {
  "opencode-go": 0,
  anthropic: 1,
  nous: 2,
  openrouter: 3,
  "openai-codex": 4,
  kimi: 5,
  zai: 6,
  deepseek: 7,
  minimax: 7,
  copilot: 8,
}

/**
 * A provider's colour, as the `--tint` its tank and its meters are drawn in. A provider's second
 * account is a shade of the same colour, and its third a further one.
 */
export function tintStyle(provider: string, twin = 0): CSSProperties {
  const sum = [...provider].reduce((total, char) => total + char.charCodeAt(0), 0)
  const color = COLOURS[TINTS[provider] ?? sum % COLOURS.length]
  const share = Math.max(40, 100 - twin * 35)
  return {
    "--tint": twin ? `color-mix(in oklab, ${color} ${share}%, var(--foreground))` : color,
  } as CSSProperties
}

/** How a bot takes its account's standing: at ease, wide-eyed, or asleep until it is back. */
const POSE: Record<Standing | "unread", FaceState> = {
  room: "idle",
  low: "waiting",
  out: "resting",
  unread: "idle",
}

/** A bot in its place. One that joins a tank already on screen hops in over the rim. */
function Floater({ drawn, children }: { drawn: RefObject<boolean>; children: ReactNode }) {
  const span = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!drawn.current || reducedMotion()) return
    span.current?.animate?.(
      [
        { transform: "translateY(-72px) rotate(-24deg)", opacity: 0 },
        { transform: "translateY(7px) rotate(6deg)", opacity: 1, offset: 0.65 },
        { transform: "none" },
      ],
      { duration: 460, easing: "cubic-bezier(0.3, 0, 0.3, 1)" },
    )
    // Only its arrival hops, not a later change to the tank it is in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <span ref={span} className="block">
      {children}
    </span>
  )
}

/** The ripple still water keeps, and the most a splash adds to it, in px. */
const STILL = 1.5
const SPLASH = 8
/** Where the float sits across the tank, by how many share it. */
const BERTHS = [[50], [29, 71], [22, 50, 78]]

interface Water {
  level: number
  swell: number
  phase: number
}

const ripple = (x: number, swell: number, phase: number) =>
  swell * (Math.sin(x * 0.075 + phase) + 0.4 * Math.sin(x * 0.13 - phase * 1.3))

function wavePath(surface: number, swell: number, phase: number, height: number) {
  const points = Array.from({ length: 21 }, (_, i) => {
    const x = i * 5
    return `${x} ${(surface + ripple(x, swell, phase)).toFixed(2)}`
  })
  return `M${points.join("L")}V${height}H0Z`
}

export function UsageTank({
  left,
  evenLeft,
  standing,
  bots,
  botOf = botById,
  height,
  coin,
  splash = 0,
  back: returns,
  waiting,
}: {
  /** The percent left; none where the account has no level to show. */
  left?: number
  /** Where an even pace would have the level now, marked on the tank's side. */
  evenLeft?: number
  standing: Standing | "unread"
  bots: string[]
  /** Resolves a bot's id to the face it floats; the sample bots where left out. */
  botOf?: (id: string) => Bot
  height: number
  /** The width of a bot alone in its tank. */
  coin: number
  /** Splashes the water each time it changes. */
  splash?: number
  /** When a spent account is back, written in its empty tank. */
  back?: string
  /** Drawn while the first answer is on its way. */
  waiting?: boolean
}) {
  const back = useRef<SVGPathElement>(null)
  const front = useRef<SVGPathElement>(null)
  const floats = useRef<(HTMLSpanElement | null)[]>([])
  const water = useRef<Water>({ level: 0, swell: 0, phase: 0.6 })
  const frame = useRef(0)
  // Bots there when the tank is first drawn don't hop in; the ones that join it later do. A child's
  // effects run before its parent's, so the first ones still find this false.
  const drawn = useRef(false)
  useEffect(() => {
    drawn.current = true
  }, [])

  // Three fit. Past that the last still shows, since it is the one that has just moved in.
  const shown = bots.length > 3 ? [...bots.slice(0, 2), ...bots.slice(-1)] : bots
  const size = shown.length > 1 ? Math.round(coin * 0.82) : coin
  const berths = BERTHS[Math.max(0, shown.length - 1)]
  // Room over a full tank for the bots to stand out of it.
  const head = Math.round(coin * 0.6)
  const surfaceAt = (level: number) => head + (1 - level / 100) * (height - head)
  const target = left ?? 0

  const draw = () => {
    const { level, swell, phase } = water.current
    const surface = surfaceAt(level)
    const depth = height - surface
    const wave = Math.min(STILL + swell, depth * 0.4)
    const dry = depth < 0.5
    back.current?.setAttribute("d", dry ? "" : wavePath(surface - 2, wave, phase + 2.2, height))
    front.current?.setAttribute("d", dry ? "" : wavePath(surface, wave, phase, height))
    floats.current.forEach((float, i) => {
      if (!float) return
      const x = berths[i]
      const floor = height - size / 2 - 4
      const y = Math.min(floor, surface + ripple(x, wave, phase) - size * 0.14)
      const lean = y === floor ? 0 : (ripple(x + 6, wave, phase) - ripple(x - 6, wave, phase)) * 3
      float.style.transform = `translate(-50%, ${(y - size / 2).toFixed(2)}px) rotate(${lean.toFixed(2)}deg)`
    })
  }

  const run = () => {
    cancelAnimationFrame(frame.current)
    if (reducedMotion()) {
      water.current = { ...water.current, level: target, swell: 0 }
      draw()
      return
    }
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, now - last) / 1000)
      last = now
      const w = water.current
      const moved = (target - w.level) * (1 - Math.exp(-dt * 8))
      w.level += moved
      w.swell = Math.min(SPLASH, w.swell * Math.exp(-dt * 1.7) + Math.abs(moved) * 0.5)
      w.phase += dt * Math.min(6, w.swell * 2.5)
      const settled = Math.abs(target - w.level) < 0.05 && w.swell < 0.05
      if (settled) w.level = target
      draw()
      if (!settled) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }

  // Before the first paint, so a coin never shows at the top of a tank it hasn't been placed in.
  useLayoutEffect(draw)
  useEffect(() => {
    run()
    return () => cancelAnimationFrame(frame.current)
    // The water runs on its own clock: only a new level or a new shape sets it going.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, height, coin])
  const crew = shown.join()
  const wasCrew = useRef(crew)
  useEffect(() => {
    if (wasCrew.current === crew) return
    wasCrew.current = crew
    if (reducedMotion()) return
    water.current.swell = SPLASH
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crew])
  useEffect(() => {
    if (!splash || reducedMotion()) return
    water.current.swell = SPLASH
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splash])

  return (
    <span
      data-tank
      className={cn(
        "relative block w-full overflow-hidden rounded-[18px]",
        left === undefined
          ? "border-2 border-dashed border-border"
          : standing === "out"
            ? "bg-muted ring-1 ring-border ring-inset"
            : "bg-(--tint)/12 ring-1 ring-(--tint)/30 ring-inset",
        waiting && "motion-safe:animate-pulse",
      )}
      style={{ height }}
    >
      <svg
        aria-hidden
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full"
      >
        <path ref={back} className="fill-(--tint)/45" />
      </svg>
      {shown.map((id, i) => (
        <span
          key={id}
          ref={(node) => {
            floats.current[i] = node
          }}
          className="absolute top-0 will-change-transform"
          style={{ left: `${berths[i]}%` }}
        >
          <Floater drawn={drawn}>
            <CoinFace coin={botOf(id)} state={POSE[standing]} size={size} cue={false} />
          </Floater>
        </span>
      ))}
      <svg
        aria-hidden
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full"
      >
        <path ref={front} className="fill-(--tint)/75" />
      </svg>
      {returns && (
        <span className="absolute inset-x-1.5 top-3 text-center text-xs leading-tight font-medium whitespace-pre-line text-muted-foreground">
          {returns}
        </span>
      )}
      {evenLeft !== undefined && standing !== "out" && (
        <span
          aria-hidden
          data-pace
          className="absolute right-0 h-[3px] w-2.5 -translate-y-1/2 rounded-l-full bg-foreground transition-[top] duration-150 motion-reduce:transition-none"
          style={{ top: surfaceAt(evenLeft) }}
        />
      )}
    </span>
  )
}
