/**
 * A bot's Coin face, rendered as a PNG for notification trays (`/.netlify/functions/face`).
 *
 * The app draws the Coin from a `Face` (`app-next/src/lib/face.ts`); this is the same shape,
 * colour, eyes and finish drawn in the app's light palette, at 192 px square with a transparent
 * background. Nothing here reads the account or the network: every pixel comes from the six query
 * fields, so the response is public and cacheable for ever.
 */
import { crc32, deflateSync } from "node:zlib"

export const EYES = ["pill", "dot", "square", "oval", "diamond", "line", "visor"] as const
export const FINISHES = ["matte", "chalk", "glass", "clay", "metal", "neon"] as const
export const LOBES = [0, 5, 6, 7, 8, 9] as const

export type Eyes = (typeof EYES)[number]
export type Finish = (typeof FINISHES)[number]

export interface CoinFace {
  /** 0–359, the coin's colour. */
  hue: number
  tone: "solid" | "light"
  lobes: number
  turn: number
  eyes: Eyes
  finish: Finish
}

/** One accent of Catppuccin Latte: the palette the notification coin is drawn in. */
interface Accent {
  hex: string
  l: number
  c: number
  h: number
}

const LATTE = {
  rosewater: { hex: "#dc8a78", l: 0.7141, c: 0.1045, h: 33.1 },
  flamingo: { hex: "#dd7878", l: 0.6856, c: 0.1259, h: 20.87 },
  pink: { hex: "#ea76cb", l: 0.7256, c: 0.1739, h: 338.43 },
  mauve: { hex: "#8839ef", l: 0.5547, c: 0.2503, h: 297.02 },
  red: { hex: "#d20f39", l: 0.5505, c: 0.2155, h: 19.81 },
  maroon: { hex: "#e64553", l: 0.6252, c: 0.1967, h: 20.27 },
  peach: { hex: "#fe640b", l: 0.692, c: 0.2041, h: 42.43 },
  yellow: { hex: "#df8e1d", l: 0.714, c: 0.1494, h: 67.78 },
  green: { hex: "#40a02b", l: 0.625, c: 0.1772, h: 140.44 },
  teal: { hex: "#179299", l: 0.6023, c: 0.0981, h: 201.1 },
  sky: { hex: "#04a5e5", l: 0.682, c: 0.1448, h: 235.38 },
  sapphire: { hex: "#209fb5", l: 0.6477, c: 0.1068, h: 212.89 },
  blue: { hex: "#1e66f5", l: 0.5586, c: 0.2255, h: 262.09 },
  lavender: { hex: "#7287fd", l: 0.6638, c: 0.1751, h: 273.13 },
  leaf: { hex: "#789d29", l: 0.6454, c: 0.146, h: 125.68 },
} as const satisfies Record<string, Accent>

type AccentName = keyof typeof LATTE
const ACCENT_NAMES = Object.keys(LATTE) as AccentName[]

const HUE_ACCENT: Record<number, AccentName> = {
  0: "red",
  25: "red",
  45: "peach",
  50: "peach",
  70: "yellow",
  80: "yellow",
  120: "leaf",
  130: "leaf",
  150: "green",
  178: "teal",
  180: "teal",
  205: "sky",
  210: "sky",
  235: "sapphire",
  240: "blue",
  262: "blue",
  288: "mauve",
  290: "mauve",
  312: "lavender",
  330: "pink",
  338: "pink",
}

function nearestAccent(hue: number): AccentName {
  let best: AccentName = "green"
  let bestDistance = 361
  for (const name of ACCENT_NAMES) {
    const turn = LATTE[name].h
    const straight = Math.abs(hue - turn) % 360
    const distance = straight > 180 ? 360 - straight : straight
    if (distance < bestDistance) {
      bestDistance = distance
      best = name
    }
  }
  return best
}

function accentForHue(hue: number): Accent {
  const normalized = ((Math.round(hue) % 360) + 360) % 360
  return LATTE[HUE_ACCENT[normalized] ?? nearestAccent(normalized)]
}

/** The six fields a face query carries, or null when any field is missing or out of range. */
export function faceFromParams(params: URLSearchParams): CoinFace | null {
  const number = (name: string, min: number, max: number) => {
    const raw = params.get(name)
    if (raw === null || raw.trim() === "") return null
    const value = Number(raw)
    return Number.isFinite(value) && value >= min && value <= max ? value : null
  }
  const hue = number("hue", 0, 359)
  const turn = number("turn", 0, 1)
  const lobes = number("lobes", 0, 9)
  const tone = params.get("tone")
  const eyes = params.get("eyes")
  const finish = params.get("finish")
  if (
    hue === null ||
    turn === null ||
    lobes === null ||
    !Number.isInteger(lobes) ||
    !(LOBES as readonly number[]).includes(lobes) ||
    (tone !== "solid" && tone !== "light") ||
    !(EYES as readonly string[]).includes(eyes ?? "") ||
    !(FINISHES as readonly string[]).includes(finish ?? "")
  ) {
    return null
  }
  return {
    hue,
    tone,
    lobes,
    turn,
    eyes: eyes as Eyes,
    finish: finish as Finish,
  }
}

type RGB = [number, number, number]

function clamp(value: number, min = 0, max = 1) {
  return Math.min(Math.max(value, min), max)
}

function hexToRgb(hex: string): RGB {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/** OKLCH to sRGB, the conversion the app's CSS `oklch()` colour performs. */
function oklchToRgb(l: number, c: number, h: number): RGB {
  const radians = (h * Math.PI) / 180
  const a = c * Math.cos(radians)
  const b = c * Math.sin(radians)
  const l1 = l + 0.3963377774 * a + 0.2158037573 * b
  const m1 = l - 0.1055613458 * a - 0.0638541728 * b
  const s1 = l - 0.0894841775 * a - 1.291485548 * b
  const l3 = l1 * l1 * l1
  const m3 = m1 * m1 * m1
  const s3 = s1 * s1 * s1
  const linear = [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ]
  const gamma = (value: number) =>
    value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055
  return linear.map((channel) => Math.round(clamp(gamma(channel)) * 255)) as RGB
}

function mix(from: RGB, to: RGB, amount: number): RGB {
  const k = clamp(amount)
  return [
    from[0] + (to[0] - from[0]) * k,
    from[1] + (to[1] - from[1]) * k,
    from[2] + (to[2] - from[2]) * k,
  ]
}

const WHITE: RGB = [255, 255, 255]
const BLACK: RGB = [0, 0, 0]

interface Palette {
  fill: RGB
  edge: RGB | null
  ink: RGB
  grain: RGB
  neonInk: RGB
  main: RGB
}

function paletteOf(face: CoinFace): Palette {
  const accent = accentForHue(face.hue)
  const main = hexToRgb(accent.hex)
  const pale = oklchToRgb(0.92, accent.c * 0.32, accent.h)
  const deep = oklchToRgb(0.36, accent.c * 0.9, accent.h)
  const white = oklchToRgb(0.99, 0.01, accent.h)
  const light = face.tone === "light"
  const glassFill = light
    ? oklchToRgb(0.94, accent.c * 0.3, accent.h)
    : oklchToRgb(0.88, accent.c * 0.5, accent.h)
  const neonFill = oklchToRgb(0.26, accent.c * 0.35, accent.h)
  const neonInk = oklchToRgb(0.9, accent.c * 0.7, accent.h)
  const fill =
    face.finish === "glass" ? glassFill : face.finish === "neon" ? neonFill : light ? pale : main
  const edge =
    face.finish === "glass" || (light && face.finish !== "neon" && face.finish !== "chalk")
      ? main
      : null
  const ink =
    face.finish === "glass" ? deep : face.finish === "neon" ? neonInk : light ? deep : white
  return {
    fill,
    edge,
    ink,
    grain: light ? main : white,
    neonInk,
    main,
  }
}

/** The eye shapes on the 48-unit box: width, height, corner radius, rotation. */
const EYE_SHAPES: Record<Eyes, [number, number, number, number]> = {
  pill: [3.6, 7.2, 1.8, 0],
  dot: [4.6, 4.6, 2.3, 0],
  square: [5, 5, 1.1, 0],
  oval: [6.6, 4.2, 2.1, 0],
  diamond: [4.6, 4.6, 0.9, 45],
  line: [6.4, 1.9, 0.95, 0],
  visor: [15.6, 4, 2, 0],
}

function insideRoundedRect(
  x: number,
  y: number,
  cx: number,
  cy: number,
  width: number,
  height: number,
  radius: number,
  degrees: number,
) {
  let dx = x - cx
  let dy = y - cy
  if (degrees) {
    const radians = (-degrees * Math.PI) / 180
    const cos = Math.cos(radians)
    const sin = Math.sin(radians)
    const rx = dx * cos - dy * sin
    const ry = dx * sin + dy * cos
    dx = rx
    dy = ry
  }
  const qx = Math.abs(dx) - (width / 2 - radius)
  const qy = Math.abs(dy) - (height / 2 - radius)
  const distance =
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius
  return distance <= 0
}

function inEyes(face: CoinFace, x: number, y: number) {
  const [width, height, radius, rotation] = EYE_SHAPES[face.eyes]
  if (face.eyes === "visor")
    return insideRoundedRect(x, y, 24, 22.4, width, height, radius, rotation)
  return (
    insideRoundedRect(x, y, 18.8, 22.4, width, height, radius, rotation) ||
    insideRoundedRect(x, y, 29.2, 22.4, width, height, radius, rotation)
  )
}

function noise(x: number, y: number) {
  let h =
    Math.imul(Math.floor(x * 13) + 374761393, 668265263) ^
    Math.imul(Math.floor(y * 13) + 1274126177, 2246822519)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

function sample(
  face: CoinFace,
  palette: Palette,
  x: number,
  y: number,
): [number, number, number, number] {
  const dx = x - 24
  const dy = y - 24
  const radius = Math.hypot(dx, dy)
  const theta = Math.atan2(dx, -dy)
  const amp = face.lobes ? 0.075 : 0
  const rough = face.finish === "chalk" ? 0.22 * Math.sin(theta * 31 + noise(x, y) * 2) : 0
  const edgeRadius = 17 * (1 + amp * Math.sin(face.lobes * theta + face.turn * Math.PI * 2)) + rough
  const neon = face.finish === "neon"
  const stroke = palette.edge ? 0.75 : neon ? 1.4 : 0
  if (radius > edgeRadius + stroke) return [0, 0, 0, 0]

  const light = face.tone === "light"
  let colour = palette.fill
  if (palette.edge && radius > edgeRadius - 0.75) colour = palette.edge
  if (neon) {
    const glow = Math.abs(radius - edgeRadius)
    const accent = accentForHue(face.hue)
    if (glow <= 0.85) colour = oklchToRgb(0.68, accent.c, accent.h)
    else if (glow <= 1.4) colour = mix(palette.fill, palette.neonInk, 0.5)
  }

  if (face.finish === "chalk" && noise(x, y) > 0.78) colour = mix(colour, palette.grain, 0.38)

  if (face.finish === "clay") {
    const shade = (dx + dy) / 34
    colour = shade < 0 ? mix(colour, WHITE, -shade * 0.4) : mix(colour, BLACK, shade * 0.24)
  }

  if (face.finish === "metal") {
    const t = clamp((x - 6 + (y - 6)) / 36)
    const sheen =
      t < 0.3
        ? 0.5 * (1 - t / 0.3)
        : t < 0.48
          ? -0.2 * ((t - 0.3) / 0.18)
          : t < 0.6
            ? 0.38 * ((t - 0.48) / 0.12)
            : t < 0.82
              ? -0.12 * ((t - 0.6) / 0.22)
              : 0.22 * ((t - 0.82) / 0.18)
    colour = sheen < 0 ? mix(colour, BLACK, -sheen) : mix(colour, WHITE, sheen)
  }

  if (inEyes(face, x, y)) colour = palette.ink

  if (face.finish === "glass") {
    if (Math.abs(radius - edgeRadius * 0.86) <= 0.45) colour = mix(colour, WHITE, 0.75)
    if (Math.abs(radius - 11.7) <= 0.9 && theta > -1.34 && theta < -0.3)
      colour = mix(colour, WHITE, 0.9)
    if (Math.hypot(x - 23.6, y - 12.2) <= 0.95) colour = mix(colour, WHITE, 0.9)
    if (((x - 28.5) / 6.2) ** 2 + ((y - 35.6) / 1.7) ** 2 <= 1) colour = mix(colour, WHITE, 0.4)
  }
  if (face.finish === "neon") {
    const glow = Math.abs(radius - edgeRadius)
    if (glow <= 0.85) colour = palette.neonInk
  }
  if (light && face.finish === "matte") {
    // A little rim light keeps a pale coin readable on a light tray.
    if (radius > edgeRadius - 0.9) colour = palette.main
  }

  return [colour[0], colour[1], colour[2], 1]
}

function encodePng(width: number, height: number, data: Uint8Array): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  const stride = width * 4
  const rows = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y++) {
    rows[y * (stride + 1)] = 0
    rows.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  const chunk = (name: string, body: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(body.length)
    const typed = Buffer.concat([Buffer.from(name, "latin1"), body])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(typed) >>> 0)
    return Buffer.concat([length, typed, crc])
  }
  return Buffer.concat([
    signature,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

/** One face as a 192 px RGBA PNG: the coin is drawn in the app's light palette. */
export function renderCoinPng(face: CoinFace, size = 192): Buffer {
  const palette = paletteOf(face)
  const data = new Uint8Array(size * size * 4)
  const span = 42
  const origin = 3
  const grid = 3
  const total = grid * grid
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0
      let g = 0
      let b = 0
      let covered = 0
      for (let sy = 0; sy < grid; sy++) {
        for (let sx = 0; sx < grid; sx++) {
          const x = origin + ((px + (sx + 0.5) / grid) / size) * span
          const y = origin + ((py + (sy + 0.5) / grid) / size) * span
          const [cr, cg, cb, ca] = sample(face, palette, x, y)
          if (!ca) continue
          r += cr
          g += cg
          b += cb
          covered++
        }
      }
      if (!covered) continue
      const at = (py * size + px) * 4
      data[at] = Math.round(r / covered)
      data[at + 1] = Math.round(g / covered)
      data[at + 2] = Math.round(b / covered)
      data[at + 3] = Math.round((covered / total) * 255)
    }
  }
  return encodePng(size, size, data)
}
