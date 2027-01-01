/**
 * First run's threads: one set of lines that stays on screen from the welcome to the first chat and
 * only changes shape. They run into the app mark, gather into a cable that stops short of the card
 * until a host answers, then ring the outline of the bot that joined. So the background says where
 * the link stands, and nothing in it repeats the words or the coins, which are ordinary elements
 * over it (`components/setup/setup-view.tsx`).
 *
 * The canvas is decoration: it takes no press, holds nothing up and is hidden from screen readers.
 */
import { accentForHue } from "./face-colours.ts"

export type ThreadShape = "iris" | "cable" | "rings"
export type LinkState = "idle" | "linking" | "failed" | "linked"

/** What the rings need of a bot's face. A bot whose host is away is drawn without its colour. */
export interface ThreadFace {
  hue: number
  /** The coin's bumps; 0 for a plain or an agent's own outline. */
  lobes: number
  turn: number
  away: boolean
}

export interface ThreadsState {
  shape: ThreadShape
  link: LinkState
  /** The bot in the middle, then the ones beside it, while the shape is `rings`. */
  bots: ThreadFace[]
}

export interface Spot {
  x: number
  y: number
  r: number
}

/** Where the elements over the canvas are, in the canvas's own pixels. */
export interface ThreadsRoom {
  card?: { x: number; y: number; w: number; h: number }
  /** The large coin or the mark, then the other bots' coins in their order. */
  coins: Spot[]
}

export interface Threads {
  set: (state: ThreadsState) => void
  /** A ring runs out from a press on the page. */
  tap: (x: number, y: number) => void
  /** Light runs once down the cable. */
  pulse: () => void
  destroy: () => void
}

const TAU = Math.PI * 2
/** Points along a line, and lines on a phone and on a wider screen. */
const POINTS = 56
const LINES = { narrow: 52, wide: 96 } as const
/** Lines each of the other bots gets round its coin. */
const EACH = 3
/** How long a change of shape takes, in seconds, before each line's own small delay. */
const TURN = { iris: 0.6, cable: 0.62, rings: 0.8 } as const
/** How long the elements take to settle in a step, the last coin of a long row included, in ms. */
const SETTLE = 2000
/** The app mark's outline, which the welcome's lines run into. */
const SWIRL = 1.15

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const ease = (t: number) => {
  const v = clamp(t)
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2
}

type Rgb = [number, number, number]
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
]
const paint = ([r, g, b]: Rgb, alpha = 1) =>
  `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${clamp(alpha).toFixed(3)})`

class Spring {
  x: number
  v = 0
  to: number
  private readonly k: number
  private readonly damp: number
  constructor(x: number, k: number, ratio: number) {
    this.x = this.to = x
    this.k = k
    this.damp = 2 * ratio * Math.sqrt(k)
  }
  step(dt: number) {
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120)
      this.v += ((this.to - this.x) * this.k - this.v * this.damp) * h
      this.x += this.v * h
    }
  }
  snap() {
    this.x = this.to
    this.v = 0
  }
}

/** The tokens the lines are drawn in (`index.css`), as the browser resolves them. */
const TOKENS = {
  page: "--background",
  from: "--thread-from",
  mid: "--thread-mid",
  to: "--thread-to",
  bad: "--destructive",
  good: "--primary",
  rest: "--input",
  light: "--thread-light",
  away: "--muted-foreground",
} as const
type Inks = Record<keyof typeof TOKENS, Rgb>

function reader() {
  const dab = document.createElement("canvas")
  dab.width = dab.height = 1
  const ctx = dab.getContext("2d", { willReadFrequently: true })
  /** A colour with an alpha of its own is read as it looks over `under`. */
  return (colour: string, under = "black"): Rgb => {
    if (!ctx) return [0, 0, 0]
    ctx.fillStyle = under
    ctx.fillRect(0, 0, 1, 1)
    ctx.fillStyle = colour
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return [r, g, b]
  }
}

const STILL: Threads = { set() {}, tap() {}, pulse() {}, destroy() {} }

/** Runs the threads on a canvas until destroyed. `measure` is asked where the elements are. */
export function mountThreads(canvas: HTMLCanvasElement, measure: () => ThreadsRoom): Threads {
  const ctx = canvas.getContext("2d", { alpha: false })
  // The component tests' DOM can neither size nor stroke a canvas, so there the page is plain.
  if (!ctx || typeof ctx.quadraticCurveTo !== "function" || !canvas.clientWidth) return STILL

  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  const read = reader()
  const colours = new Map<string, Rgb>()
  let inks = {} as Inks
  let dark = false
  let w = 0
  let h = 0
  let scale = 1
  let quality = 1
  let state: ThreadsState = { shape: "iris", link: "idle", bots: [] }
  let was: ThreadFace | undefined
  let room: ThreadsRoom = { coins: [] }
  let looking = 0
  let t = 0
  let age = 99
  let ripple = 99
  let shook = 0
  let lit = 0
  let turned = SWIRL
  let raf = 0
  let last = 0
  let first = true
  let hit: { x: number; y: number; t: number } | undefined
  const pointer = { x: 0, y: 0, on: false }
  const cx = new Spring(0, 70, 0.95)
  const cy = new Spring(0, 70, 0.95)
  const big = new Spring(60, 90, 0.9)
  const plug = new Spring(0, 150, 0.5)
  const push = new Spring(0, 60, 0.9)
  const pts: Float32Array[] = []
  let from: Float32Array[] | undefined
  const beats: number[] = []

  const readInks = () => {
    const styles = getComputedStyle(canvas)
    const page = styles.getPropertyValue(TOKENS.page)
    inks = Object.fromEntries(
      Object.entries(TOKENS).map(([name, token]) => [
        name,
        read(styles.getPropertyValue(token), page),
      ]),
    ) as Inks
    dark = document.documentElement.classList.contains("dark")
    colours.clear()
  }
  /** A bot's colour, turned a little round the wheel and lighter or darker as its rings go out. */
  const colourOf = (face: ThreadFace, turn = 0, lift = 0): Rgb => {
    if (face.away) return inks.away
    const id = `${face.hue} ${Math.round(turn)} ${lift.toFixed(2)}`
    const held = colours.get(id)
    if (held) return held
    const { l, c, h: hue } = accentForHue(face.hue, dark)
    const made = read(`oklch(${(l + lift).toFixed(3)} ${c} ${(hue + turn).toFixed(1)})`)
    colours.set(id, made)
    return made
  }
  const sweep = (v: number) =>
    v < 0.55 ? blend(inks.from, inks.mid, v / 0.55) : blend(inks.mid, inks.to, (v - 0.55) / 0.45)

  const draw = (dt: number, still: boolean) => {
    const wide = w >= 1024
    const n = wide ? LINES.wide : LINES.narrow
    const reach = Math.hypot(w, h)
    const wave = still ? 0 : 1
    const move = (spring: Spring, to: number) => {
      spring.to = to
      if (still || first) spring.snap()
      else spring.step(dt)
      return spring.x
    }
    t += still ? 0 : dt
    age += still ? 99 : dt
    ripple += still ? 99 : dt
    shook = Math.max(0, shook - dt * 0.8)
    lit = Math.max(0, lit - dt * 0.7)
    if (hit && (hit.t += dt) > 1.2) hit = undefined

    const { shape, link, bots } = state
    const { card } = room
    const main = room.coins[0]
    const face = bots[0]
    const x0 = move(cx, main?.x ?? w / 2)
    const y0 = move(cy, main?.y ?? h * 0.4)
    const r0 = move(big, main?.r ?? 70)
    const plugged = move(plug, link === "linking" || link === "linked" || shape === "rings" ? 1 : 0)
    move(push, pointer.on ? 1 : 0)
    while (pts.length < n) pts.push(new Float32Array(POINTS * 2))

    // A slow light behind the lines, so the page has depth out to its edges.
    ctx.fillStyle = paint(inks.page)
    ctx.fillRect(0, 0, w, h)
    const tone =
      face && shape === "rings"
        ? blend(sweep(0.5), colourOf(face), smooth(0.1, 0.7, age))
        : sweep(0.5)
    const edge = face && shape === "rings" ? tone : sweep(dark ? 0.9 : 0.1)
    const glow = ctx.createRadialGradient(x0, y0, r0 * 0.6, x0, y0, reach * 0.62)
    glow.addColorStop(0, paint(tone, dark ? 0.34 : 0.2))
    glow.addColorStop(0.5, paint(edge, dark ? 0.12 : 0.09))
    glow.addColorStop(1, paint(tone, dark ? 0.02 : 0.04))
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)

    let px = 0
    let py = 0
    const iris = (i: number, k: number) => {
      const q = 1 - k
      const angle =
        (i / n) * TAU +
        SWIRL * Math.pow(q, 0.8) +
        wave * (0.05 * Math.sin(t * 0.7 + i * 0.35 + q * 5) + t * 0.025)
      const r = (r0 * 1.2 + Math.pow(q, 1.35) * reach * 0.62) * (1 + 0.05 * q * Math.sin(i * 1.9))
      px = x0 + r * Math.sin(angle)
      py = y0 - r * Math.cos(angle)
    }
    const slack = 1 - clamp(plugged, -0.6, 1.2)
    const wobble = shook * shook
    const socket = card
      ? wide
        ? { x: card.x, y: card.y + Math.min(118, card.h * 0.4) }
        : { x: card.x + card.w / 2, y: card.y }
      : { x: w / 2, y: h / 2 }
    const cable = (i: number, k: number) => {
      if (!card) return iris(i, k)
      // Each line keeps the side of the page it came from, so none cross on the way in.
      const g = ((((i / n + turned / TAU + 0.5) % 1) + 1) % 1) - 0.5
      const e = ease(k * 1.25)
      const sway = wave * (1 - e * 0.55) * Math.sin(t * 0.9 + i * 0.5 + k * 4)
      const knot = wobble * Math.sin(k * 14 + i * 2.1) * k
      if (!wide) {
        const side = socket.y * 0.74
        const p = (g + 0.5) * (w + 2 * side)
        const sx = p < side ? -30 : p > side + w ? w + 30 : p - side
        const sy = p < side ? side - p : p > side + w ? p - side - w : -30
        px = mix(sx, socket.x + g * 54, e) + sway * 9 + knot * 34
        py = mix(sy, socket.y - 30 * slack - wobble * 60 * k, k) + sway * 3
        return
      }
      const right = g > 0
      const f = Math.abs(g) * 2 - 0.5
      const gap = 46 * slack
      const run = w / 2 - 12
      const p = (f + 0.5) * (h + 2 * run)
      const out = p < run ? run - p : p > run + h ? p - run - h : -40
      const sy = p < run ? -40 : p > run + h ? h + 40 : p - run
      const side = card.x - gap
      const end = right ? w - side : side
      // Lines from over and under the card go round its corners; the rest come in level.
      const round = smooth(side - 120, side + 40, out)
      const ex = mix(k, ease(k * 1.2), round)
      const ey = mix(e, k, round)
      px = mix(right ? w - out : out, end + (right ? 90 : -90) * wobble * k, ex) + sway * 3
      py = mix(sy, socket.y + f * 78, ey) + sway * mix(13, 5, round) + knot * 46
    }
    // Only bots with a place on the page get lines; the rest of the lines ring the main coin.
    const beside = Math.min(Math.max(0, room.coins.length - 1), bots.length - 1, Math.floor(n / 8))
    const own = n - Math.max(0, beside) * EACH
    const far = Math.max(w * 0.8, reach * 0.62)
    const rings = (i: number, k: number) => {
      if (i < own) {
        const j = i / (own - 1)
        const near = ripple - j * 0.75
        const on = smooth(0, 0.45, near)
        const shown = on > 0.5 || !was ? face : was
        const base =
          r0 * 1.24 +
          Math.pow(j, 1.25) * (far - r0) * (1 + wave * 0.012 * Math.sin(t * 0.8 - i * 0.3)) +
          Math.sin(clamp(near / 0.5) * Math.PI) * 9
        const angle = k * TAU + i * 0.004 + wave * t * 0.02 * (1 - j)
        const lobes = shown?.lobes ?? 0
        const bump = lobes ? 0.075 * Math.abs(on * 2 - 1) : 0
        const r =
          base * (1 + bump * Math.sin(lobes * angle + ((shown?.turn ?? 0) + j * 0.35) * TAU))
        px = x0 + r * Math.sin(angle)
        py = y0 - r * Math.cos(angle)
        return
      }
      const which = Math.floor((i - own) / EACH) + 1
      const spot = room.coins[which]
      const bot = bots[which]
      const angle = k * TAU
      const bump = bot.lobes ? 0.075 * Math.sin(bot.lobes * angle + bot.turn * TAU) : 0
      const r = spot.r * (1.18 + ((i - own) % EACH) * 0.17) * (1 + bump)
      px = spot.x + r * Math.sin(angle)
      py = spot.y - r * Math.cos(angle)
    }
    const place = shape === "iris" ? iris : shape === "cable" ? cable : rings

    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    const bend = wide ? 9000 : 3200
    const give = wide ? 44 : 26
    for (let i = 0; i < n; i++) {
      const line = pts[i]
      const old = from?.[i]
      const late = old ? (age - (i % 13) * 0.014) / TURN[shape] : 9
      for (let m = 0; m < POINTS; m++) {
        const k = m / (POINTS - 1)
        place(i, k)
        if (old && late < 2) {
          const e = ease(late - (1 - k) * (shape === "rings" ? 0.35 : 0.5))
          px = mix(old[m * 2], px, e)
          py = mix(old[m * 2 + 1], py, e)
        }
        if (push.x > 0.01) {
          const dx = px - pointer.x
          const dy = py - pointer.y
          const q = Math.exp(-(dx * dx + dy * dy) / bend) * push.x
          if (q > 0.01) {
            const d = Math.hypot(dx, dy) || 1
            px += (dx / d) * q * give
            py += (dy / d) * q * give
          }
        }
        if (hit) {
          const dx = px - hit.x
          const dy = py - hit.y
          const d = Math.hypot(dx, dy) || 1
          const q = Math.exp(-((d - hit.t * 700) ** 2) / 2600) * (1 - hit.t / 1.2) * 18
          px += (dx / d) * q
          py += (dy / d) * q
        }
        line[m * 2] = px
        line[m * 2 + 1] = py
      }

      let ink: Rgb
      let alpha = 0.92
      let width = wide ? 2.6 : 2
      if (shape === "rings" && face) {
        if (i < own) {
          const j = i / (own - 1)
          const on = smooth(0, 0.3, ripple - j * 0.75)
          const lift = ((dark ? -0.12 : 0.06) * Math.round(Math.sin(i * 0.7) * 3)) / 3
          const turn = 34 * (Math.round(j * 12) / 12 - 0.3)
          ink = blend(colourOf(was ?? face, turn, lift), colourOf(face, turn, lift), on)
          alpha = mix(0.95, 0.28, j)
          width *= mix(1.25, 0.8, j)
        } else {
          ink = colourOf(bots[Math.floor((i - own) / EACH) + 1])
          alpha = 0.7 - ((i - own) % EACH) * 0.2
          width *= 0.8
        }
        // Out of the cable, a line takes its bot's colour on the way.
        if (from && age < 0.7)
          ink = blend(sweep(Math.abs((2 * i) / n - 1)), ink, smooth(0.1, 0.7, age))
      } else {
        ink = sweep(Math.abs((2 * i) / n - 1))
        if (link === "failed") ink = blend(ink, inks.bad, 0.75)
      }
      ctx.strokeStyle = paint(ink, alpha)
      ctx.lineWidth = width
      ctx.beginPath()
      // A ring that has arrived joins its own start in a curve; anything else has two ends.
      const loop = shape === "rings" && (!old || late >= 2)
      if (loop) ctx.moveTo((line[0] + line[2]) / 2, (line[1] + line[3]) / 2)
      else ctx.moveTo(line[0], line[1])
      for (let m = 1; m < POINTS - 1; m++)
        ctx.quadraticCurveTo(
          line[m * 2],
          line[m * 2 + 1],
          (line[m * 2] + line[m * 2 + 2]) / 2,
          (line[m * 2 + 1] + line[m * 2 + 3]) / 2,
        )
      if (loop)
        ctx.quadraticCurveTo(line[0], line[1], (line[0] + line[2]) / 2, (line[1] + line[3]) / 2)
      else ctx.lineTo(line[POINTS * 2 - 2], line[POINTS * 2 - 1])
      ctx.stroke()

      // Light runs down the cable while the host is asked, and now and then into the mark.
      const asking = shape === "cable" && (link === "linking" || lit > 0)
      if (still || !(asking || (shape === "iris" && i % 6 === 0))) continue
      const at = (t * (asking ? 0.95 : 0.16) + i * 0.381) % 1
      const m = Math.min(POINTS - 4, Math.floor(at * (POINTS - 3)))
      ctx.strokeStyle = paint(inks.light, asking ? 1 : 0.8)
      ctx.beginPath()
      ctx.moveTo(line[m * 2], line[m * 2 + 1])
      for (let q = 1; q < 3; q++) ctx.lineTo(line[(m + q) * 2], line[(m + q) * 2 + 1])
      ctx.stroke()
    }

    if (shape === "cable" && card) {
      // The socket on the card's edge: at rest, refused, or joined.
      ctx.fillStyle = paint(
        link === "failed" ? inks.bad : blend(inks.rest, inks.good, clamp(plugged)),
      )
      ctx.beginPath()
      if (wide) {
        ctx.roundRect(card.x - 5, socket.y - 48, 10, 96, 5)
        ctx.roundRect(card.x + card.w - 5, socket.y - 48, 10, 96, 5)
      } else ctx.roundRect(socket.x - 36, card.y - 5, 72, 10, 5)
      ctx.fill()
    }
    first = false
  }

  const size = () => {
    w = canvas.clientWidth
    h = canvas.clientHeight
    scale = Math.min(w >= 1024 ? 1.5 : 2, window.devicePixelRatio || 1) * quality
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
  }
  const paintFrame = (dt: number, still: boolean) => {
    if (!w || !h) return
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    draw(dt, still)
  }
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame)
    const gap = now - last
    last = now
    // The elements only move as a step arrives, so they are only measured then.
    if (looking > 0) {
      looking -= gap
      room = measure()
    }
    // A phone that can't keep up draws the lines softer rather than slower.
    if (gap > 0 && gap < 200 && quality > 0.5) {
      beats.push(gap)
      if (beats.length >= 60) {
        const middle = beats.sort((a, b) => a - b)[30]
        beats.length = 0
        if (middle > 21) {
          quality = quality > 0.8 ? 0.72 : 0.5
          size()
        }
      }
    }
    paintFrame(Math.min(0.05, gap / 1000), false)
  }
  const run = () => {
    cancelAnimationFrame(raf)
    raf = 0
    if (document.hidden) return
    room = measure()
    if (reduced.matches) return paintFrame(0, true)
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }
  const look = () => {
    looking = SETTLE
    if (reduced.matches) run()
  }

  const sized = new ResizeObserver(() => {
    if (canvas.clientWidth !== w || canvas.clientHeight !== h) size()
    look()
    if (!raf) run()
  })
  // A card can change height from its own form state without a step change, so it is watched too.
  let card: Element | undefined
  const watchCard = () => {
    const next = canvas.parentElement?.querySelector('[data-threads="card"]') ?? undefined
    if (next === card) return
    if (card) sized.unobserve(card)
    if (next) sized.observe(next)
    card = next
  }
  const themed = new MutationObserver(() => {
    readInks()
    run()
  })
  const moved = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect()
    Object.assign(pointer, { x: event.clientX - box.left, y: event.clientY - box.top, on: true })
  }
  // A lifted finger leaves no pointer behind; a mouse stays where it is.
  const left = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") pointer.on = false
  }
  const gone = () => (pointer.on = false)

  readInks()
  size()
  room = measure()
  sized.observe(canvas)
  watchCard()
  themed.observe(document.documentElement, { attributeFilter: ["class", "data-theme"] })
  document.addEventListener("visibilitychange", run)
  reduced.addEventListener("change", run)
  window.addEventListener("pointermove", moved, { passive: true })
  window.addEventListener("pointerup", left)
  window.addEventListener("pointercancel", left)
  document.documentElement.addEventListener("pointerleave", gone)

  return {
    set(next) {
      const [a, b] = [state.bots[0], next.bots[0]]
      if (next.shape !== state.shape) {
        from = first ? undefined : pts.map((line) => line.slice())
        if (next.shape === "cable") turned = SWIRL + (reduced.matches ? 0 : t * 0.025)
        age = 0
        was = undefined
      } else if (
        a &&
        b &&
        (a.hue !== b.hue || a.lobes !== b.lobes || a.turn !== b.turn || a.away !== b.away)
      ) {
        was = a
        ripple = 0
      }
      if (next.link === "failed" && state.link !== "failed") {
        shook = 1
        plug.v = -9
      }
      state = next
      watchCard()
      look()
      if (!raf) run()
    },
    tap(x, y) {
      if (!reduced.matches) hit = { x, y, t: 0 }
    },
    pulse() {
      lit = 1
    },
    destroy() {
      cancelAnimationFrame(raf)
      sized.disconnect()
      themed.disconnect()
      document.removeEventListener("visibilitychange", run)
      reduced.removeEventListener("change", run)
      window.removeEventListener("pointermove", moved)
      window.removeEventListener("pointerup", left)
      window.removeEventListener("pointercancel", left)
      document.documentElement.removeEventListener("pointerleave", gone)
    },
  }
}
