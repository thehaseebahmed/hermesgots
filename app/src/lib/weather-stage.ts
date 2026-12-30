/**
 * The canvas a composer's weather is drawn on: its size, its inks, its clock and what the reader is
 * doing to it. A scene (`weather-scenes.ts`) only draws. The origin is the box's own top-left corner,
 * so `y < 0` is the sky over the box and `y > 0` is inside it.
 */

/** How far the sky reaches over the box, and how far the weather spills past its sides, in px. */
export const SKY = 112
export const BLEED = 16
/** The box's corner, as `ComposerBox` rounds it. */
export const CORNER = 26

const INKS = [
  "sun",
  "sun-core",
  "ray",
  "night",
  "star",
  "moon",
  "cloud",
  "cloud-shade",
  "storm",
  "storm-shade",
  "bolt",
  "bolt-core",
  "mist",
  "rain",
  "rain-light",
  "snow",
  "snow-shade",
  "flake",
  "frost",
  "grass",
  "grass-deep",
  "grass-tip",
  "gust",
] as const
type Ink = (typeof INKS)[number]
/** One of the weather's colours, at an opacity. */
export type InkOf = (name: Ink, alpha?: number) => string

export interface Frame {
  ctx: CanvasRenderingContext2D
  /** Seconds since the scene began, and since the last frame. */
  t: number
  dt: number
  w: number
  h: number
  /** Where the pointer is and how fast it moves, in px and px a second; `on` once it is near. */
  pointer: { x: number; y: number; vx: number; on: boolean }
  /** 0 to 1: how far the weather inside the box has stood back for the words. */
  calm: number
  /** 0 to 1: how far the weather has come up, from away to all there. */
  rise: number
  /** 1 the moment a message is sent, then dying away. */
  gust: number
  ink: InkOf
}

export type Scene = (frame: Frame) => void
export type SceneMaker = (room: { w: number; h: number; ink: InkOf; dpr: number }) => Scene

export interface Stage {
  /** Brings the weather up, or sends it away; `onGone` is told once nothing of it is left. */
  setOn: (on: boolean) => void
  /** Words are in the box, so what is drawn behind them fades. */
  setCalm: (calm: boolean) => void
  /** A message left: the weather answers once. */
  stir: () => void
  destroy: () => void
}

/** The y of the box's top edge at `x`, following its round corners. */
export function edgeAt(x: number, w: number) {
  const r = Math.min(CORNER, w / 2)
  const in_ = Math.min(x, w - x)
  if (in_ >= r) return 0
  const away = r - Math.max(0, in_)
  return r - Math.sqrt(r * r - away * away)
}

/** Reads the inks as the browser resolves them, so they follow the theme and take an opacity. */
function readInks(canvas: HTMLCanvasElement): InkOf {
  const styles = getComputedStyle(canvas)
  const dab = document.createElement("canvas")
  dab.width = dab.height = 1
  const ctx = dab.getContext("2d", { willReadFrequently: true })!
  const found = new Map<Ink, string>()
  for (const name of INKS) {
    ctx.fillStyle = styles.getPropertyValue(`--wx-${name}`)
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    found.set(name, `${r} ${g} ${b}`)
  }
  return (name, alpha = 1) => `rgb(${found.get(name)} / ${Math.min(1, Math.max(0, alpha))})`
}

/** Rubs out the sky's top and sides, so nothing ends at the canvas's own straight edge. */
function feather(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const fade = (x0: number, y0: number, x1: number, y1: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1)
    g.addColorStop(0, "rgb(0 0 0 / 1)")
    g.addColorStop(1, "rgb(0 0 0 / 0)")
    return g
  }
  ctx.save()
  ctx.globalCompositeOperation = "destination-out"
  ctx.fillStyle = fade(0, -SKY, 0, -SKY + 40)
  ctx.fillRect(-BLEED, -SKY, w + BLEED * 2, 40)
  for (const [from, to] of [
    [-BLEED, 0],
    [w + BLEED, w],
  ]) {
    ctx.fillStyle = fade(from, 0, to, 0)
    ctx.fillRect(Math.min(from, to), -SKY, BLEED, SKY + h)
  }
  ctx.restore()
}

/** How long the weather takes to come up and to leave, in seconds; a still one only fades. */
const RISE = 0.9
const SET = 0.3
const FADE_MS = 100

/** How long a still frame's weather has been falling, for a reader who asked for no motion. */
const STILL_STEPS = 80
const STILL_DT = 1 / 20

export interface StageOptions {
  /** Where another box's weather left off, so this one goes on from there. */
  from?: { rise: number; t: number }
  onGone?: () => void
  /** Told each frame how far up the weather is, for the box that may take it over. */
  onRise?: (rise: number, t: number) => void
}

/**
 * Runs a scene on a canvas until it is destroyed. It starts away and comes up with `setOn`. It rests
 * out of sight and under reduced motion.
 */
export function mountWeather(
  canvas: HTMLCanvasElement,
  make: SceneMaker,
  { from, onGone, onRise }: StageOptions = {},
): Stage {
  const ctx = canvas.getContext("2d")
  // The component tests' DOM can neither size nor see a canvas, so there the box is simply plain.
  if (!ctx || typeof ResizeObserver === "undefined" || typeof IntersectionObserver === "undefined")
    return { setOn: (on) => void (on || onGone?.()), setCalm() {}, stir() {}, destroy() {} }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  const pointer = { x: 0, y: 0, vx: 0, on: false }
  let w = 0
  let h = 0
  let dpr = 1
  let ink = readInks(canvas)
  let scene: Scene | undefined
  let t = from?.t ?? 0
  let rise = from?.rise ?? 0
  let on = rise > 0
  let fading = 0
  let calm = 0
  let calmTo = 0
  let gust = 0
  let raf = 0
  let last = 0
  let seen = true

  const draw = (dt: number) => {
    if (!scene) return
    t += dt
    ctx.setTransform(dpr, 0, 0, dpr, BLEED * dpr, SKY * dpr)
    ctx.clearRect(-BLEED, -SKY, w + BLEED * 2, h + SKY)
    const up = 1 - (1 - rise) ** 3
    scene({ ctx, t, dt, w, h, pointer, calm, rise: up, gust, ink })
    feather(ctx, w, h)
    if (up === 1) return
    ctx.save()
    ctx.globalCompositeOperation = "destination-in"
    ctx.fillStyle = `rgb(0 0 0 / ${up})`
    ctx.fillRect(-BLEED, -SKY, w + BLEED * 2, h + SKY)
    ctx.restore()
  }
  const still = () => {
    calm = calmTo
    rise = 1
    onRise?.(on ? 1 : 0, t)
    canvas.style.transition = `opacity ${FADE_MS}ms`
    canvas.style.opacity = on ? "1" : "0"
    clearTimeout(fading)
    if (!on) fading = window.setTimeout(() => onGone?.(), FADE_MS)
    if (t < STILL_STEPS * STILL_DT) for (let i = 0; i < STILL_STEPS; i++) draw(STILL_DT)
    else draw(0)
  }
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame)
    // A tab that was away comes back to the next frame, not to the minutes it missed.
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    calm += (calmTo - calm) * Math.min(1, dt * 5)
    gust *= Math.exp(-dt * 1.9)
    pointer.vx *= Math.exp(-dt * 6)
    rise = Math.min(1, Math.max(0, rise + dt / (on ? RISE : -SET)))
    onRise?.(rise, t)
    draw(dt)
    if (!on && rise === 0) {
      cancelAnimationFrame(raf)
      raf = 0
      onGone?.()
    }
  }
  const run = () => {
    cancelAnimationFrame(raf)
    raf = 0
    // Out of sight there is nothing to watch leave.
    if (!seen && !on) return onGone?.()
    if (!seen || !scene) return
    if (reduced.matches) return still()
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }
  const build = () => {
    if (!w) return
    scene = make({ w, h, ink, dpr })
    run()
  }

  const sized = new ResizeObserver(() => {
    const nextW = canvas.clientWidth - BLEED * 2
    const nextH = canvas.clientHeight - SKY
    const nextDpr = Math.min(2, devicePixelRatio || 1)
    if (nextW === w && nextH === h && nextDpr === dpr) return
    // A box growing with its words keeps its weather; only a new width lays it out again.
    const relay = nextW !== w || nextDpr !== dpr
    ;[w, h, dpr] = [nextW, nextH, nextDpr]
    canvas.width = Math.round(canvas.clientWidth * dpr)
    canvas.height = Math.round(canvas.clientHeight * dpr)
    if (relay) build()
    else draw(0)
  })
  sized.observe(canvas)
  const watched = new IntersectionObserver((entries) => {
    seen = entries[entries.length - 1].isIntersecting
    run()
  })
  watched.observe(canvas)
  const themed = new MutationObserver(() => {
    ink = readInks(canvas)
    build()
  })
  themed.observe(document.documentElement, { attributeFilter: ["class", "data-theme"] })

  const moved = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect()
    const x = event.clientX - box.left - BLEED
    const y = event.clientY - box.top - SKY
    const near = x > -40 && x < w + 40 && y > -SKY && y < h + 20
    if (near && pointer.on) {
      const speed = (x - pointer.x) * 60
      pointer.vx += (Math.max(-900, Math.min(900, speed)) - pointer.vx) * 0.3
    }
    Object.assign(pointer, { x, y, on: near })
  }
  // A lifted finger leaves no pointer behind; a mouse stays where it is.
  const left = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") pointer.on = false
  }
  const gone = () => (pointer.on = false)
  window.addEventListener("pointermove", moved, { passive: true })
  window.addEventListener("pointerup", left)
  window.addEventListener("pointercancel", left)
  document.documentElement.addEventListener("pointerleave", gone)
  reduced.addEventListener("change", run)

  return {
    setOn(next) {
      if (next === on) return
      on = next
      run()
    },
    setCalm(quiet) {
      calmTo = quiet ? 1 : 0
      if (reduced.matches && t) still()
    },
    stir() {
      if (!reduced.matches) gust = 1
    },
    destroy() {
      cancelAnimationFrame(raf)
      clearTimeout(fading)
      sized.disconnect()
      watched.disconnect()
      themed.disconnect()
      window.removeEventListener("pointermove", moved)
      window.removeEventListener("pointerup", left)
      window.removeEventListener("pointercancel", left)
      document.documentElement.removeEventListener("pointerleave", gone)
      reduced.removeEventListener("change", run)
    },
  }
}
