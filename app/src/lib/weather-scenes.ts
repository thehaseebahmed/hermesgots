/**
 * Eight weathers for the composer. Each one sits on the box's top edge, leaves a trace inside it,
 * moves out of the pointer's way and answers a sent message once. All of it is drawn here: no
 * pictures. `weather-stage.ts` gives the canvas, the inks and the clock.
 */
import {
  BLEED,
  CORNER,
  SKY,
  edgeAt,
  type Frame,
  type InkOf,
  type Scene,
  type SceneMaker,
} from "./weather-stage"
import type { Weather } from "./weather-hours"
import { seeded } from "./seeded"

const TAU = Math.PI * 2
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const smooth = (lo: number, hi: number, v: number) => {
  const k = clamp((v - lo) / (hi - lo))
  return k * k * (3 - 2 * k)
}
/** Slow uneven waves, from about -1 to 1. */
const wave = (x: number) =>
  (Math.sin(x) + Math.sin(x * 2.3 + 1.7) * 0.6 + Math.sin(x * 4.1) * 0.3) / 1.9

type Ctx = CanvasRenderingContext2D

function boxPath(ctx: Ctx, w: number, h: number) {
  ctx.roundRect(0, 0, w, h, Math.min(CORNER, h / 2))
}
/** Draws only inside the box. */
function inside({ ctx, w, h }: Frame, draw: () => void) {
  ctx.save()
  ctx.beginPath()
  boxPath(ctx, w, h)
  ctx.clip()
  draw()
  ctx.restore()
}
/** Draws only outside the box, so what stands behind it is hidden by it. */
function behind({ ctx, w, h }: Frame, draw: () => void) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(-BLEED, -SKY, w + BLEED * 2, SKY + h)
  boxPath(ctx, w, h)
  ctx.clip("evenodd")
  draw()
  ctx.restore()
}
/** Runs a path along the box's top edge, `lift` px over it. */
function alongEdge(ctx: Ctx, w: number, lift: (x: number) => number, from = 0, to = w) {
  const step = from < to ? 3 : -3
  for (let x = from; step > 0 ? x < to : x > to; x += step) ctx.lineTo(x, edgeAt(x, w) - lift(x))
  ctx.lineTo(to, edgeAt(to, w) - lift(to))
}
function dot(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fill()
}
function glow(ctx: Ctx, x: number, y: number, r: number, stops: [number, string][]) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  for (const [at, colour] of stops) g.addColorStop(at, colour)
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, r * 2, r * 2)
}
/** A picture drawn once and stamped each frame, at the screen's own sharpness. */
function stamp(w: number, h: number, dpr: number, draw: (ctx: Ctx) => void) {
  const canvas = document.createElement("canvas")
  canvas.width = Math.ceil(w * dpr)
  canvas.height = Math.ceil(h * dpr)
  const ctx = canvas.getContext("2d")!
  ctx.scale(dpr, dpr)
  draw(ctx)
  return canvas
}

/** A low sun half risen behind the box, its light falling into it. It leans toward the pointer. */
const sunny: SceneMaker = ({ w }) => {
  const rand = seeded(7)
  const home = w * 0.72
  let x = home
  const rays = Array.from({ length: 15 }, (_, i) => ({
    at: (i / 15) * TAU + rand() * 0.2,
    wide: 0.05 + rand() * 0.09,
    long: 62 + rand() * 44,
    beat: rand() * TAU,
  }))
  const motes = Array.from({ length: 26 }, () => ({
    x: rand() * w,
    y: -rand() * SKY * 0.85,
    r: 0.6 + rand() * 1.1,
    rise: 2 + rand() * 5,
    beat: rand() * TAU,
  }))
  return (f) => {
    const { ctx, t, dt, h, ink, pointer, calm, gust, rise } = f
    const lean = pointer.on ? clamp(pointer.x - home, -70, 70) : 0
    x += (home + lean - x) * Math.min(1, dt * 1.8)
    // It comes up from behind the box, and sets there.
    const y = -3 + (1 - rise) * 46
    behind(f, () => {
      glow(ctx, x, y, 108, [
        [0, ink("sun", 0.55 + gust * 0.25)],
        [0.35, ink("sun", 0.2 + gust * 0.15)],
        [1, ink("sun", 0)],
      ])
      for (const ray of rays) {
        const at = ray.at + t * 0.035
        const long = ray.long * (0.88 + 0.12 * Math.sin(t * 0.7 + ray.beat)) + gust * 22
        const g = ctx.createRadialGradient(x, y, 22, x, y, long)
        g.addColorStop(0, ink("ray", 0.42))
        g.addColorStop(1, ink("ray", 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.arc(x, y, long, at - ray.wide, at + ray.wide)
        ctx.fill()
      }
      const disc = ctx.createRadialGradient(x - 5, y - 8, 2, x, y, 23)
      disc.addColorStop(0, ink("sun-core"))
      disc.addColorStop(1, ink("sun"))
      ctx.fillStyle = disc
      dot(ctx, x, y, 23)
    })
    inside(f, () => {
      // One row's words run right under the sun, so its light falls softer there.
      const soft = (1 - calm * 0.45) * (h < 60 ? 0.5 : 1)
      glow(ctx, x, 0, 200, [
        [0, ink("sun", 0.3 * soft)],
        [0.4, ink("sun", 0.11 * soft)],
        [1, ink("sun", 0)],
      ])
      // Light through a window: two slanted shafts from the sun's foot.
      for (const [off, wide] of [
        [-26, 30],
        [20, 18],
      ]) {
        const g = ctx.createLinearGradient(0, 0, 0, h)
        g.addColorStop(0, ink("ray", (0.17 + 0.04 * Math.sin(t * 0.5 + off)) * soft))
        g.addColorStop(1, ink("ray", 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.moveTo(x + off, 0)
        ctx.lineTo(x + off + wide, 0)
        ctx.lineTo(x + off + wide * 1.5 - h * 0.7, h)
        ctx.lineTo(x + off - h * 0.7, h)
        ctx.fill()
      }
    })
    const rim = ctx.createLinearGradient(x - 130, 0, x + 130, 0)
    rim.addColorStop(0, ink("sun-core", 0))
    rim.addColorStop(0.5, ink("sun-core", 0.95))
    rim.addColorStop(1, ink("sun-core", 0))
    ctx.strokeStyle = rim
    ctx.lineWidth = 1.5
    ctx.beginPath()
    alongEdge(ctx, w, () => -0.5)
    ctx.stroke()
    for (const m of motes) {
      m.y -= (m.rise + gust * 40) * dt
      m.x += Math.sin(t * 0.5 + m.beat) * 4 * dt
      if (m.y < -SKY) m.y = -4
      const lit = 1 - clamp(Math.abs(m.x - x) / 170)
      ctx.fillStyle = ink("sun", lit * (0.45 + 0.4 * Math.sin(t * 1.4 + m.beat)))
      dot(ctx, m.x, m.y, m.r)
    }
  }
}

/** A crescent and stars over the box. The stars near the pointer join into a constellation. */
const night: SceneMaker = ({ w }) => {
  const rand = seeded(21)
  const moon = { x: w - 62, y: -58 }
  const stars = Array.from({ length: Math.round(w / 7) }, () => {
    const big = rand()
    return {
      x: rand() * w,
      y: -8 - rand() * (SKY - 22),
      r: big > 0.88 ? 1.7 : 0.5 + big * 0.7,
      beat: rand() * TAU,
      pace: 0.5 + rand() * 1.6,
      near: 0,
    }
  }).filter((s) => Math.hypot(s.x - moon.x, s.y - moon.y) > 26)
  let next = 2.5
  let fall: { x: number; y: number; age: number } | undefined
  let sent = 0
  return (f) => {
    const { ctx, t, dt, h, ink, pointer, calm, gust, rise } = f
    const moonY = moon.y + (1 - rise) * 80
    behind(f, () => {
      // A dome rather than a band, so the dusk runs out before the box's corners do.
      ctx.save()
      ctx.translate(w / 2, 6)
      ctx.scale(w / 2 / SKY, 0.86)
      glow(ctx, 0, 0, SKY, [
        [0, ink("night", 0.42)],
        [0.5, ink("night", 0.2)],
        [1, ink("night", 0)],
      ])
      ctx.restore()
      glow(ctx, moon.x, moonY, 46, [
        [0, ink("moon", 0.26)],
        [1, ink("moon", 0)],
      ])
    })
    inside(f, () => {
      const soft = 1 - calm * 0.4
      const wash = ctx.createLinearGradient(0, 0, 0, h)
      wash.addColorStop(0, ink("night", 0.17 * soft))
      wash.addColorStop(1, ink("night", 0.05 * soft))
      ctx.fillStyle = wash
      ctx.fillRect(0, 0, w, h)
      glow(ctx, moon.x, 0, 120, [
        [0, ink("moon", 0.13 * soft)],
        [1, ink("moon", 0)],
      ])
    })

    for (const s of stars) {
      const close = pointer.on ? 1 - clamp(Math.hypot(s.x - pointer.x, s.y - pointer.y) / 66) : 0
      s.near += (close - s.near) * Math.min(1, dt * 7)
    }
    const lit = stars.filter((s) => s.near > 0.08)
    ctx.lineWidth = 0.75
    for (const [i, a] of lit.entries())
      for (const b of lit.slice(i + 1)) {
        const far = Math.hypot(a.x - b.x, a.y - b.y)
        if (far > 40) continue
        ctx.strokeStyle = ink("star", Math.min(a.near, b.near) * (1 - far / 48))
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
    for (const s of stars) {
      const twinkle = 0.55 + 0.45 * Math.sin(t * s.pace + s.beat)
      ctx.fillStyle = ink("star", 0.25 + twinkle * 0.6 + s.near * 0.5)
      dot(ctx, s.x, s.y, s.r + s.near * 0.8)
      if (s.r < 1.7) continue
      // The brightest few carry a four-pointed glint.
      const reach = 4 + twinkle * 2.5
      ctx.beginPath()
      for (let i = 0; i < 8; i++) {
        const long = i % 2 ? 0.7 : reach
        ctx.lineTo(s.x + Math.cos((i * TAU) / 8) * long, s.y + Math.sin((i * TAU) / 8) * long)
      }
      ctx.fill()
    }

    behind(f, () => {
      ctx.translate(moon.x, moonY)
      ctx.rotate(2.6)
      ctx.fillStyle = ink("moon")
      ctx.beginPath()
      ctx.arc(0, 0, 13, -Math.PI / 2, Math.PI / 2, true)
      ctx.ellipse(0, 0, 6, 13, 0, Math.PI / 2, (Math.PI * 3) / 2)
      ctx.fill()
    })

    if ((t > next || gust > sent + 0.5) && !fall) {
      fall = { x: w * (0.08 + rand() * 0.35), y: -SKY + 26 + rand() * 14, age: 0 }
      next = t + 6 + rand() * 6
    }
    sent = gust
    if (fall) {
      fall.age += dt
      const go = fall.age / 0.9
      const x = fall.x + go * 150
      const y = fall.y + go * 46
      const tail = ctx.createLinearGradient(x - 54, y - 16.5, x, y)
      tail.addColorStop(0, ink("star", 0))
      tail.addColorStop(1, ink("star", Math.sin(clamp(go) * Math.PI)))
      ctx.strokeStyle = tail
      ctx.lineWidth = 1.6
      ctx.lineCap = "round"
      ctx.beginPath()
      ctx.moveTo(x - 54, y - 16.5)
      ctx.lineTo(x, y)
      ctx.stroke()
      if (go >= 1) fall = undefined
    }
    const rim = ctx.createLinearGradient(moon.x - 150, 0, moon.x + 90, 0)
    rim.addColorStop(0, ink("moon", 0))
    rim.addColorStop(0.65, ink("moon", 0.75))
    rim.addColorStop(1, ink("moon", 0))
    ctx.strokeStyle = rim
    ctx.lineWidth = 1
    ctx.beginPath()
    alongEdge(ctx, w, () => -0.5)
    ctx.stroke()
  }
}

/** One cumulus: soft puffs heaped into a dome, lit from above and thinning out at its foot. */
function cloudStamp(
  seed: number,
  wide: number,
  tall: number,
  dpr: number,
  ink: InkOf,
  [light, shade]: ["cloud", "cloud-shade"] | ["storm", "storm-shade"],
) {
  const rand = seeded(seed)
  const lean = 0.36 + rand() * 0.28
  /** The heap's height at 0 to 1 along it: one main dome and a lower shoulder. */
  const heap = (at: number) =>
    Math.max(
      Math.exp(-(((at - lean) / 0.2) ** 2)),
      0.62 * Math.exp(-(((at - (lean + 0.3)) / 0.17) ** 2)),
      0.5 * Math.exp(-(((at - (lean - 0.27)) / 0.15) ** 2)),
    )
  const puffs = Array.from({ length: 46 }, () => {
    const at = 0.1 + rand() * 0.8
    const up = heap(at) * Math.sqrt(rand())
    const r = tall * (0.13 + rand() * 0.15 + (1 - up) * 0.04)
    return { x: at * wide, y: tall * 0.8 - up * (tall * 0.8 - r - 1), r }
  }).sort((a, b) => a.y - b.y)
  return stamp(wide, tall, dpr, (ctx) => {
    for (const p of puffs) {
      // Each puff first throws a soft shadow on the ones behind it, which gives the heap its folds.
      ctx.globalCompositeOperation = "source-atop"
      const cast = ctx.createRadialGradient(p.x, p.y, p.r * 0.5, p.x, p.y, p.r * 1.5)
      cast.addColorStop(0, ink(shade, 0.3))
      cast.addColorStop(1, ink(shade, 0))
      ctx.fillStyle = cast
      dot(ctx, p.x, p.y, p.r * 1.5)
      ctx.globalCompositeOperation = "source-over"
      const g = ctx.createRadialGradient(p.x - p.r * 0.15, p.y - p.r * 0.3, 0, p.x, p.y, p.r)
      g.addColorStop(0, ink(light))
      g.addColorStop(0.5, ink(light, 0.85))
      g.addColorStop(1, ink(light, 0))
      ctx.fillStyle = g
      dot(ctx, p.x, p.y, p.r)
    }
    ctx.globalCompositeOperation = "source-atop"
    const dusk = ctx.createLinearGradient(0, tall * 0.25, 0, tall)
    dusk.addColorStop(0, ink(shade, 0))
    dusk.addColorStop(1, ink(shade, 0.85))
    ctx.fillStyle = dusk
    ctx.fillRect(0, 0, wide, tall)
    ctx.globalCompositeOperation = "destination-out"
    const foot = ctx.createLinearGradient(0, tall * 0.68, 0, tall * 0.98)
    foot.addColorStop(0, "rgb(0 0 0 / 0)")
    foot.addColorStop(1, "rgb(0 0 0 / 1)")
    ctx.fillStyle = foot
    ctx.fillRect(0, tall * 0.68, wide, tall)
  })
}

/** Clouds drifting past behind the box, their shadows crossing it. The pointer parts them. */
const cloudy: SceneMaker = ({ w, ink, dpr }) => {
  const rand = seeded(33)
  const lane = (count: number, tall: number, lift: number, pace: number, front: boolean) =>
    Array.from({ length: count }, (_, i) => {
      const high = tall * (0.76 + rand() * 0.5)
      const wide = high * (2 + rand() * 0.8)
      return {
        x: ((i + rand() * 0.5) / count) * (w + 160) - 80,
        y: lift - high,
        wide,
        high,
        pace,
        front,
        push: 0,
        beat: rand() * TAU,
        art: cloudStamp(Math.floor(rand() * 1e6), wide, high, dpr, ink, ["cloud", "cloud-shade"]),
      }
    })
  const clouds = [
    ...lane(Math.max(3, Math.round(w / 130)), 60, 2, 3.2, false),
    ...lane(Math.max(3, Math.round(w / 112)), 72, 24, 7, true),
  ]
  return (f) => {
    const { ctx, t, dt, h, ink: paint, pointer, calm, gust } = f
    for (const c of clouds) {
      c.x += (c.pace + gust * 130 * (c.front ? 1 : 0.6)) * dt
      if (c.x > w + 80) c.x = -80 - c.wide
      const off = c.x + c.wide / 2 + c.push - pointer.x
      const near = pointer.on && pointer.y < 24 ? 1 - clamp(Math.abs(off) / 90) : 0
      const to = near * (off < 0 ? -1 : 1) * (c.front ? 46 : 22)
      c.push += (to - c.push) * Math.min(1, dt * 3.2)
    }
    behind(f, () => {
      for (const c of clouds) {
        ctx.globalAlpha = c.front ? 1 : 0.55
        const bob = Math.sin(t * 0.5 + c.beat) * 1.5
        ctx.drawImage(c.art, c.x + c.push, c.y + bob, c.wide, c.high)
      }
    })
    inside(f, () => {
      for (const c of clouds) {
        if (!c.front) continue
        ctx.save()
        ctx.translate(c.x + c.push + c.wide / 2, 4)
        ctx.scale(1, 0.42)
        glow(ctx, 0, 0, c.wide * 0.62, [
          [0, paint("cloud-shade", 0.26 * (1 - calm * 0.5))],
          [1, paint("cloud-shade", 0)],
        ])
        ctx.restore()
      }
      const cool = ctx.createLinearGradient(0, 0, 0, h)
      cool.addColorStop(0, paint("cloud-shade", 0.12))
      cool.addColorStop(1, paint("cloud-shade", 0))
      ctx.fillStyle = cool
      ctx.fillRect(0, 0, w, h)
    })
  }
}

/** Mist rolling over the edge and into the box. The pointer wipes it clear, and it closes again. */
const fog: SceneMaker = ({ w, ink, dpr }) => {
  const rand = seeded(45)
  const puff = stamp(128, 128, dpr, (ctx) =>
    glow(ctx, 64, 64, 64, [
      [0, ink("mist", 0.5)],
      [0.45, ink("mist", 0.24)],
      [1, ink("mist", 0)],
    ]),
  )
  const banks = Array.from({ length: Math.round(w / 11) }, (_, i) => {
    const low = Math.pow(rand(), 0.7)
    return {
      x: rand() * (w + 200) - 100,
      y: -54 + low * 74,
      rx: 55 + rand() * 80,
      ry: 15 + rand() * 24,
      pace: (i % 2 ? 1 : -0.7) * (4 + rand() * 9),
      thick: 0.35 + low * 0.65,
      beat: rand() * TAU,
    }
  })
  let wiped: { x: number; y: number; age: number }[] = []
  return (f) => {
    const { ctx, t, dt, h, pointer, calm, gust } = f
    const thin = 1 - gust * 0.85
    for (const b of banks) {
      b.x += (b.pace + gust * 160) * dt
      if (b.x > w + 130) b.x = -130
      if (b.x < -130) b.x = w + 130
      // Thinner once it is over the words.
      const reach = 1 - smooth(-14, 6, b.y) * (0.62 + calm * 0.25)
      ctx.globalAlpha = clamp(b.thick * (0.8 + 0.2 * Math.sin(t * 0.6 + b.beat)) * reach * thin)
      ctx.drawImage(puff, b.x - b.rx, b.y - b.ry, b.rx * 2, b.ry * 2)
    }
    ctx.globalAlpha = 1
    inside(f, () => {
      const veil = ctx.createLinearGradient(0, 0, 0, h)
      veil.addColorStop(0, f.ink("mist", 0.16 * (1 - calm * 0.6) * thin))
      veil.addColorStop(1, f.ink("mist", 0))
      ctx.fillStyle = veil
      ctx.fillRect(0, 0, w, h)
    })
    const latest = wiped[wiped.length - 1]
    if (pointer.on && (!latest || Math.hypot(latest.x - pointer.x, latest.y - pointer.y) > 7))
      wiped.push({ x: pointer.x, y: pointer.y, age: 0 })
    else if (pointer.on && latest) latest.age = Math.min(latest.age, 0.35)
    ctx.save()
    ctx.globalCompositeOperation = "destination-out"
    for (const spot of wiped) {
      spot.age += dt
      const left = smooth(0, 0.3, spot.age) * (1 - smooth(0.6, 2.8, spot.age))
      glow(ctx, spot.x, spot.y, 36 + spot.age * 5, [
        [0, `rgb(0 0 0 / ${0.5 * left})`],
        [0.5, `rgb(0 0 0 / ${0.26 * left})`],
        [1, "rgb(0 0 0 / 0)"],
      ])
    }
    ctx.restore()
    wiped = wiped.filter((spot) => spot.age < 2.8).slice(-60)
  }
}

interface Shower {
  count: number
  slant: number
  pace: number
  seed: number
}

/** Rain that breaks on the box's edge, and on a small dry circle round the pointer. */
function shower(w: number, { count, slant, pace, seed }: Shower): Scene {
  const rand = seeded(seed)
  const DRY = 24
  const span = w + BLEED * 2 + SKY * slant
  const anew = () => rand() * span - BLEED - SKY * slant
  const drops = Array.from({ length: count }, () => {
    const near = rand()
    return { x: anew(), y: -rand() * SKY, near, long: 7 + near * 12, v: pace * (0.65 + near * 0.5) }
  })
  let bits: { x: number; y: number; vx: number; vy: number; age: number }[] = []
  let rings: { x: number; age: number; r: number }[] = []
  const splash = (x: number, y: number, near: number) => {
    for (let i = 0; i < 1 + near * 2; i++)
      bits.push({ x, y, vx: (rand() - 0.5) * 70, vy: -30 - rand() * 55 * near, age: 0 })
  }
  return ({ ctx, dt, ink, pointer, gust }) => {
    ctx.lineCap = "round"
    for (const d of drops) {
      const fell = d.v * dt * (1 + gust * 0.8)
      d.y += fell
      d.x += fell * slant
      const land = d.x > 0 && d.x < w ? edgeAt(d.x, w) : CORNER
      const dry =
        pointer.on && d.y < pointer.y && Math.hypot(d.x - pointer.x, d.y - pointer.y) < DRY
      if (dry || d.y > land) {
        if (dry) splash(d.x, d.y, 0.5)
        else if (d.near > 0.6 && d.x > 4 && d.x < w - 4) {
          splash(d.x, land, d.near)
          if (d.near > 0.8) rings.push({ x: d.x, age: 0, r: 5 + d.near * 6 })
        }
        d.x = anew()
        d.y = -SKY - rand() * 30
        continue
      }
      const tail = ctx.createLinearGradient(d.x - d.long * slant, d.y - d.long, d.x, d.y)
      tail.addColorStop(0, ink("rain", 0))
      tail.addColorStop(1, ink("rain", 0.3 + d.near * 0.55))
      ctx.strokeStyle = tail
      ctx.lineWidth = 0.7 + d.near * 0.7
      ctx.beginPath()
      ctx.moveTo(d.x - d.long * slant, d.y - d.long)
      ctx.lineTo(d.x, d.y)
      ctx.stroke()
    }
    for (const b of bits) {
      b.age += dt
      b.vy += 340 * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      ctx.fillStyle = ink("rain", 0.85 * (1 - b.age / 0.34))
      dot(ctx, b.x, b.y, 0.85)
    }
    bits = bits.filter((b) => b.age < 0.34 && b.y < edgeAt(clamp(b.x, 0, w), w) + 1)
    ctx.lineWidth = 1
    for (const r of rings) {
      r.age += dt
      const go = r.age / 0.5
      ctx.strokeStyle = ink("rain", 0.5 * (1 - go))
      ctx.beginPath()
      ctx.ellipse(r.x, edgeAt(r.x, w) + 1, r.r * go + 1, (r.r * go) / 4 + 0.4, 0, 0, TAU)
      ctx.stroke()
    }
    rings = rings.filter((r) => r.age < 0.5)
    // The film of water the drops land in.
    ctx.strokeStyle = ink("rain", 0.6)
    ctx.lineWidth = 1.25
    ctx.beginPath()
    alongEdge(ctx, w, () => 0, 8, w - 8)
    ctx.stroke()
  }
}

/** Beads of water on the box's glass; now and then one runs down and leaves a trail. */
function beads(w: number, h: number, seed: number): Scene {
  const rand = seeded(seed)
  const all = Array.from({ length: Math.round(w / 6) }, () => ({
    x: 10 + rand() * (w - 20),
    y: 8 + rand() * (h - 14),
    r: 0.8 + Math.pow(rand(), 2.4) * 2.6,
  })).filter((b) => b.x > w * 0.5) // Clear of the words' start and the controls under them.
  let run: { x: number; y: number; from: number; r: number; beat: number } | undefined
  let next = 1
  return (f) => {
    const { ctx, t, dt, ink, calm, gust } = f
    inside(f, () => {
      const soft = 1 - calm * 0.7
      const wash = ctx.createLinearGradient(0, 0, 0, f.h)
      wash.addColorStop(0, ink("rain", 0.14 * soft))
      wash.addColorStop(1, ink("rain", 0.04 * soft))
      ctx.fillStyle = wash
      ctx.fillRect(0, 0, w, f.h)
      if (!run && (t > next || gust > 0.8)) {
        run = { x: w * (0.52 + rand() * 0.44), y: 4, from: 4, r: 2.4 + rand(), beat: rand() * TAU }
        next = t + 1.5 + rand() * 3
      }
      if (run) {
        // It sticks, then slips, as a drop on a window does.
        run.y += (10 + 58 * Math.max(0, Math.sin(run.y * 0.16 + run.beat))) * dt
        const trail = ctx.createLinearGradient(0, run.from, 0, run.y)
        trail.addColorStop(0, ink("rain", 0))
        trail.addColorStop(1, ink("rain", 0.4 * soft))
        ctx.strokeStyle = trail
        ctx.lineWidth = run.r * 0.9
        ctx.beginPath()
        for (let y = run.from; y <= run.y; y += 3) ctx.lineTo(run.x + wave(y * 0.07) * 2, y)
        ctx.stroke()
        bead(ctx, ink, run.x + wave(run.y * 0.07) * 2, run.y, run.r, soft)
        if (run.y > f.h + 6) run = undefined
      }
      for (const b of all) bead(ctx, ink, b.x, b.y, b.r, soft * 0.8)
    })
  }
}
function bead(ctx: Ctx, ink: InkOf, x: number, y: number, r: number, soft: number) {
  ctx.fillStyle = ink("rain", 0.42 * soft)
  dot(ctx, x, y, r)
  if (r < 1.3) return
  ctx.fillStyle = ink("rain-light", 0.75 * soft)
  dot(ctx, x - r * 0.3, y - r * 0.35, r * 0.32)
}

const rain: SceneMaker = ({ w, h }) => {
  const falling = shower(w, { count: Math.round(w / 6), slant: 0.1, pace: 330, seed: 57 })
  const glass = beads(w, h, 58)
  return (f) => {
    glass(f)
    falling(f)
  }
}

/** The seconds a strike lasts, and the least time between two: well under three flashes a second. */
const STRIKE = 0.55
const STRIKE_GAP = 2.2

/** A thunderhead over hard slanting rain. Lightning finds the pointer, and every sent message. */
const storm: SceneMaker = ({ w, h, ink, dpr }) => {
  const rand = seeded(64)
  const falling = shower(w, { count: Math.round(w / 4.6), slant: 0.32, pace: 430, seed: 65 })
  const glass = beads(w, h, 66)
  const spread = Math.max(7, Math.round(w / 36))
  const heads = Array.from({ length: spread }, (_, i) => {
    const high = 46 + rand() * 24
    const wide = high * (2.1 + rand() * 0.8)
    return {
      x: ((i + 0.5) / spread) * w - wide / 2 + (rand() - 0.5) * 20,
      y: -SKY + 8 + rand() * 12,
      wide,
      high,
      beat: rand() * TAU,
      art: cloudStamp(Math.floor(rand() * 1e6), wide, high, dpr, ink, ["storm", "storm-shade"]),
    }
  })
  type Point = [number, number]
  /** A jagged line between two points, broken in half again and again. */
  const jag = (a: Point, b: Point, rough: number): Point[] => {
    if (rough < 1.6) return [a, b]
    const mid: Point = [
      (a[0] + b[0]) / 2 + (rand() - 0.5) * rough * 1.7,
      (a[1] + b[1]) / 2 + (rand() - 0.5) * rough * 0.5,
    ]
    return [...jag(a, mid, rough / 2), ...jag(mid, b, rough / 2).slice(1)]
  }
  let bolt: { paths: Point[][]; x: number; from: number; age: number } | undefined
  let next = 1.4
  let last = -STRIKE_GAP
  const strike = (t: number, at: number) => {
    const x = clamp(at, 24, w - 24)
    const from = clamp(x + (rand() - 0.5) * 70, 20, w - 20)
    const main = jag([from, -SKY + 50], [x, edgeAt(x, w)], 20)
    const fork = main[Math.floor(main.length * 0.4)]
    const side = rand() < 0.5 ? -1 : 1
    bolt = {
      paths: [main, jag(fork, [fork[0] + side * (22 + rand() * 16), fork[1] + 26], 9)],
      x,
      from,
      age: 0,
    }
    last = t
    next = t + 4 + rand() * 4
  }
  return (f) => {
    const { ctx, t, dt, pointer, gust, calm, ink: paint } = f
    if ((t > next || gust > 0.95) && t - last > STRIKE_GAP)
      strike(t, pointer.on ? pointer.x : w * (0.15 + rand() * 0.7))
    glass(f)
    falling(f)
    const flash = bolt ? Math.pow(1 - bolt.age / STRIKE, 1.6) : 0
    for (const c of heads) {
      const sway = Math.sin(t * 0.3 + c.beat) * 5
      ctx.drawImage(c.art, c.x + sway, c.y, c.wide, c.high)
    }
    if (!bolt) return
    glow(ctx, bolt.from, -SKY + 46, 84, [
      [0, paint("bolt", 0.6 * flash)],
      [1, paint("bolt", 0)],
    ])
    const { x } = bolt
    inside(f, () =>
      glow(ctx, x, 0, 230, [
        [0, paint("bolt", 0.5 * flash * (1 - calm * 0.4))],
        [0.5, paint("bolt", 0.14 * flash)],
        [1, paint("bolt", 0)],
      ]),
    )
    ctx.lineJoin = "round"
    for (const [i, path] of bolt.paths.entries())
      for (const [wide, colour] of [
        [8, paint("bolt", 0.16 * flash)],
        [3.4, paint("bolt", 0.55 * flash)],
        [i ? 0.9 : 1.5, paint("bolt-core", flash)],
      ] as [number, string][]) {
        ctx.lineWidth = wide
        ctx.strokeStyle = colour
        ctx.beginPath()
        for (const [px, py] of path) ctx.lineTo(px, py)
        ctx.stroke()
      }
    bolt.age += dt
    if (bolt.age > STRIKE) bolt = undefined
  }
}

/** Frost ferns grown in from the corners, away from where the words start. */
function frostStamp(w: number, h: number, dpr: number, ink: InkOf) {
  const rand = seeded(83)
  return stamp(w, h, dpr, (ctx) => {
    ctx.lineCap = "round"
    const fern = (x: number, y: number, turn: number, long: number, depth: number) => {
      if (long < 2.5) return
      const steps = Math.max(3, Math.round(long / 6.5))
      let [px, py, at] = [x, y, turn]
      for (let i = 0; i < steps; i++) {
        const nx = px + Math.cos(at) * (long / steps)
        const ny = py + Math.sin(at) * (long / steps)
        ctx.strokeStyle = ink("frost", (0.7 - depth * 0.2) * (1 - i / (steps * 1.25)))
        ctx.lineWidth = depth ? 0.5 : 0.8
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(nx, ny)
        ctx.stroke()
        if (depth < 2)
          for (const side of [-1, 1])
            fern(nx, ny, at + side * 1.02, long * 0.36 * (1 - i / steps), depth + 1)
        ;[px, py, at] = [nx, ny, at + (rand() - 0.5) * 0.16]
      }
    }
    for (const [x, y, from, to, count, long] of [
      [w, 4, Math.PI * 0.6, Math.PI * 1.04, 5, 66],
      [0, h, -Math.PI * 0.42, -0.05, 4, 40],
      [w, h, Math.PI * 1.05, Math.PI * 1.4, 4, 42],
    ])
      for (let i = 0; i < count; i++)
        fern(
          x,
          y,
          from + ((i + rand() * 0.6) / count) * (to - from),
          long * (0.6 + rand() * 0.5),
          0,
        )
  })
}

/** Snow that settles on the box. The pointer sweeps it off and it builds up again. */
const snow: SceneMaker = ({ w, h, ink, dpr }) => {
  const rand = seeded(82)
  const STEP = 3
  const rest = Float32Array.from({ length: Math.ceil(w / STEP) + 1 }, (_, i) => {
    const x = i * STEP
    const taper = smooth(5, 40, Math.min(x, w - x))
    return (8 + wave(x * 0.028) * 3 + wave(x * 0.11 + 2) * 0.8) * taper
  })
  const lying = Float32Array.from(rest)
  const depthAt = (x: number) => lying[clamp(Math.round(x / STEP), 0, lying.length - 1)]
  const flakes = Array.from({ length: Math.round(w / 5.2) }, () => {
    const near = Math.pow(rand(), 1.6)
    return {
      x: rand() * w,
      y: -rand() * SKY,
      r: 0.7 + near * 1.6,
      v: 13 + near * 22,
      sway: 5 + rand() * 9,
      beat: rand() * TAU,
      near,
    }
  })
  const icicles = [0.07, 0.1, 0.62, 0.66, 0.86, 0.9, 0.93].map((at) => ({
    x: at * w,
    long: 5 + rand() * 7,
    wide: 1.6 + rand() * 1.2,
  }))
  let powder: { x: number; y: number; vx: number; vy: number; r: number; age: number }[] = []
  const kick = (x: number, amount: number, vx: number) => {
    for (let i = 0; i < amount; i++)
      powder.push({
        x: x + (rand() - 0.5) * 8,
        y: edgeAt(x, w) - rand() * 8,
        vx: vx * (0.1 + rand() * 0.22) + (rand() - 0.5) * 30,
        vy: -18 - rand() * 52,
        r: 0.6 + rand() * 1.1,
        age: 0,
      })
  }
  const frost = frostStamp(w, h, dpr, ink)
  let sent = 0
  return (f) => {
    const { ctx, t, dt, pointer, calm, gust, ink: paint } = f
    const shaken = gust > sent + 0.5
    sent = gust
    const sweeping = pointer.on && pointer.y > -30 && pointer.y < 16
    for (let i = 0; i < lying.length; i++) {
      const x = i * STEP
      if (shaken) {
        if (rand() < 0.4) kick(x, 1, 0)
        lying[i] *= 0.45
      }
      const near = sweeping ? 1 - clamp(Math.abs(x - pointer.x) / 24) : 0
      if (near && lying[i] > 1.5 && Math.abs(pointer.vx) > 40 && rand() < 0.2)
        kick(x, 1, pointer.vx)
      lying[i] += (rest[i] - lying[i]) * dt * 0.3 - lying[i] * near * Math.min(1, dt * 9)
    }

    inside(f, () => {
      const cold = ctx.createLinearGradient(0, 0, 0, f.h)
      cold.addColorStop(0, paint("frost", 0.14))
      cold.addColorStop(1, paint("frost", 0.03))
      ctx.fillStyle = cold
      ctx.fillRect(0, 0, w, f.h)
      ctx.globalAlpha = 0.75 - calm * 0.6
      ctx.drawImage(frost, 0, 0, w, h)
      ctx.globalAlpha = 1
    })

    ctx.fillStyle = paint("snow-shade", 0.85)
    for (const c of icicles) {
      const top = edgeAt(c.x, w)
      const long = c.long * clamp(depthAt(c.x) / 6)
      ctx.beginPath()
      ctx.moveTo(c.x - c.wide, top)
      ctx.quadraticCurveTo(c.x - 0.3, top + long * 0.5, c.x, top + long)
      ctx.quadraticCurveTo(c.x + 0.3, top + long * 0.5, c.x + c.wide, top)
      ctx.fill()
    }
    // The bank: its top from what lies there, its foot curling a little over the edge.
    const body = ctx.createLinearGradient(0, -11, 0, 5)
    body.addColorStop(0, paint("snow"))
    body.addColorStop(0.5, paint("snow"))
    body.addColorStop(1, paint("snow-shade"))
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.moveTo(4, edgeAt(4, w))
    alongEdge(
      ctx,
      w,
      (x) => {
        const i = Math.round(x / STEP)
        return (
          ((lying[Math.max(0, i - 1)] ?? 0) + depthAt(x) * 2 + (lying[i + 1] ?? depthAt(x))) / 4
        )
      },
      4,
      w - 4,
    )
    alongEdge(ctx, w, (x) => -Math.min(1, depthAt(x) / 5) * (2.4 + wave(x * 0.09) * 1.3), w - 4, 4)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = paint("snow-shade", 0.5)
    ctx.lineWidth = 0.75
    ctx.stroke()

    ctx.fillStyle = paint("flake")
    for (const p of flakes) {
      p.y += p.v * dt * (1 + gust)
      p.x += Math.sin(t * 0.9 + p.beat) * p.sway * dt
      if (pointer.on) {
        const away = Math.hypot(p.x - pointer.x, p.y - pointer.y)
        if (away < 34)
          p.x += (Math.sign(p.x - pointer.x) * (34 - away) * 2.4 + pointer.vx * 0.1) * dt
      }
      const land = edgeAt(clamp(p.x, 0, w), w) - depthAt(p.x)
      if (p.y > land || p.x < -BLEED || p.x > w + BLEED) {
        p.x = rand() * w
        p.y = -SKY - rand() * 16
      }
      ctx.globalAlpha = 0.45 + p.near * 0.55
      dot(ctx, p.x, p.y, p.r)
    }
    for (const p of powder) {
      p.age += dt
      p.vy += 95 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      ctx.globalAlpha = 0.9 * (1 - p.age / 0.9)
      dot(ctx, p.x, p.y, p.r)
    }
    ctx.globalAlpha = 1
    powder = powder.filter((p) => p.age < 0.9).slice(-160)
  }
}

/** Long grass on the box's edge, bowing as each gust crosses it. The pointer parts the blades. */
const windy: SceneMaker = ({ w }) => {
  const rand = seeded(91)
  const blades = Array.from({ length: Math.round(w / 2.1) }, () => {
    const x = 7 + rand() * (w - 14)
    // Tall in tufts at the sides and short in the middle, so the box's top stays open.
    const tuft = 0.36 + 0.64 * Math.pow(Math.abs(x / w - 0.46) * 2, 1.3)
    const shade = rand()
    return {
      x,
      tall: (12 + rand() * 38) * tuft * (0.85 + wave(x * 0.05) * 0.25) + 3,
      wide: 0.8 + rand() * 1.1,
      give: 0.75 + rand() * 0.5,
      push: 0,
      shade: (shade < 0.4 ? "grass-deep" : shade < 0.85 ? "grass" : "grass-tip") as
        "grass-deep" | "grass" | "grass-tip",
    }
  }).sort((a, b) => b.tall - a.tall)
  const bend = blades.map(() => 0)
  /** How hard it blows at `x`: a steady breeze with gusts travelling along it. */
  const blowing = (x: number, t: number, gust: number) =>
    0.24 +
    0.42 * Math.pow(0.5 + 0.5 * Math.sin(x * 0.013 - t * 1.7), 2) +
    0.09 * Math.sin(x * 0.07 - t * 5.2) +
    gust * 0.85

  // A gust's own line: along, once round a curl, and on.
  const lines = [0.08, 0.42, 0.74].map((at, i) => {
    const y = -44 - i * 19
    const curl = w * (0.42 + rand() * 0.28)
    const r = 6 + rand() * 4
    const path: [number, number][] = []
    for (let x = -40; x < curl; x += 4) path.push([x, y + Math.sin(x * 0.022 + i * 2) * 5])
    const [cx, cy] = path[path.length - 1]
    for (let a = 0; a <= TAU; a += 0.3)
      path.push([cx + Math.sin(a) * r + a * 2, cy - r + Math.cos(a) * r])
    const [ex, ey] = path[path.length - 1]
    for (let x = ex; x < w + 60; x += 4) path.push([x, ey + Math.sin((x - ex) * 0.022) * 5])
    return { path, go: at }
  })
  const seeds = Array.from({ length: 9 }, () => ({
    x: rand() * w,
    y: -22 - rand() * 66,
    r: 2.2 + rand() * 1.6,
    beat: rand() * TAU,
  }))
  return (f) => {
    const { ctx, t, dt, h, ink, pointer, calm, gust } = f
    inside(f, () => {
      const ground = ctx.createLinearGradient(0, 0, 0, h * 0.8)
      ground.addColorStop(0, ink("grass", 0.2 * (1 - calm * 0.4)))
      ground.addColorStop(1, ink("grass", 0))
      ctx.fillStyle = ground
      ctx.fillRect(0, 0, w, h)
    })

    ctx.lineCap = "butt"
    for (const line of lines) {
      line.go += dt * (0.23 + gust * 0.5)
      if (line.go > 1.35) line.go = -rand() * 0.3
      const head = line.go * line.path.length
      const SPAN = 34
      ctx.lineWidth = 1.3
      for (let k = 1; k < SPAN; k++) {
        const i = Math.floor(head) - k
        const [a, b] = [line.path[i], line.path[i + 1]]
        if (!a || !b) continue
        ctx.strokeStyle = ink("gust", 0.75 * Math.sin((k / SPAN) * Math.PI))
        ctx.beginPath()
        ctx.moveTo(...a)
        ctx.lineTo(...b)
        ctx.stroke()
      }
    }

    for (const [i, b] of blades.entries()) {
      const off = b.x - pointer.x
      const near =
        pointer.on && pointer.y > -44 && pointer.y < 18 ? 1 - clamp(Math.abs(off) / 30) : 0
      b.push += (near * (off < 0 ? -1.5 : 1.5) - b.push) * Math.min(1, dt * 9)
      const to = clamp(blowing(b.x, t, gust) * b.give + b.push, -1.35, 1.35)
      // Under no motion at all (`dt` 0) a blade stands where the wind has it.
      bend[i] += (to - bend[i]) * (dt ? Math.min(1, dt * 8) : 1)
      const lean = bend[i]
      const foot = edgeAt(b.x, w) + 1.5
      const tipX = b.x + Math.sin(lean) * b.tall
      const tipY = foot - Math.cos(lean) * b.tall
      const midX = b.x + Math.sin(lean * 0.35) * b.tall * 0.55
      const midY = foot - Math.cos(lean * 0.35) * b.tall * 0.55
      ctx.fillStyle = ink(b.shade)
      ctx.beginPath()
      ctx.moveTo(b.x - b.wide, foot)
      ctx.quadraticCurveTo(midX - b.wide * 0.6, midY, tipX, tipY)
      ctx.quadraticCurveTo(midX + b.wide * 0.6, midY, b.x + b.wide, foot)
      ctx.fill()
    }

    ctx.lineCap = "round"
    ctx.lineWidth = 0.6
    for (const s of seeds) {
      const blow = blowing(s.x, t, gust)
      s.x += (16 + blow * 62) * dt
      s.y += Math.sin(t * 1.3 + s.beat) * 7 * dt
      if (s.x > w + BLEED) {
        s.x = -BLEED
        s.y = -22 - rand() * 66
      }
      ctx.save()
      ctx.translate(s.x, s.y)
      ctx.rotate(0.3 + blow * 0.6)
      ctx.strokeStyle = ink("gust", 0.95)
      ctx.beginPath()
      for (let a = -1.1; a <= 1.11; a += 0.44) {
        ctx.moveTo(0, 0)
        ctx.lineTo(Math.sin(a) * s.r * 1.5, -Math.cos(a) * s.r * 1.5)
      }
      ctx.moveTo(0, 0)
      ctx.lineTo(0, s.r * 1.6)
      ctx.stroke()
      ctx.fillStyle = ink("grass-deep")
      dot(ctx, 0, s.r * 1.7, 0.8)
      ctx.restore()
    }
  }
}

export const SCENES: Record<Weather, SceneMaker> = {
  sunny,
  night,
  cloudy,
  fog,
  rain,
  storm,
  snow,
  windy,
}
