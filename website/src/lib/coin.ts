/**
 * The bots' coins, drawn as SVG markup so a page can set them at build time and the hero film and the
 * leaderboard can set them in the browser. The drawing is the new app's `BotCoin`
 * (app-next/src/components/bot-coin.tsx) and its numbers are the app's (`coin.ts`, `lib/face.ts`);
 * keep them in step when the app's coin changes. The motion is in site.css under `.bc`.
 *
 * The app picks light or dark colours from its theme. The site follows the system, so a coin drawn
 * with `mode: "auto"` paints every colour that differs between the two as `light-dark()`, which
 * reads the page's `color-scheme`.
 */

type Eyes = "pill" | "dot" | "square" | "oval" | "diamond" | "line" | "visor"
type Finish = "matte" | "chalk" | "glass" | "clay" | "metal" | "neon"

interface Face {
  name: string
  hue: number
  tone: "solid" | "light"
  lobes: number
  turn: number
  eyes: Eyes
  finish: Finish
}

/** The ten ready faces the new app's setup offers, in the app's order. */
export const READY_FACES: readonly Face[] = [
  { name: "Ember", hue: 25, eyes: "square", finish: "chalk", lobes: 6, tone: "solid", turn: 0.1 },
  { name: "Copper", hue: 45, eyes: "pill", finish: "metal", lobes: 9, tone: "solid", turn: 0.4 },
  { name: "Marigold", hue: 70, eyes: "oval", finish: "clay", lobes: 8, tone: "light", turn: 0.2 },
  { name: "Pickle", hue: 130, eyes: "line", finish: "neon", lobes: 5, tone: "solid", turn: 0.6 },
  { name: "Pine", hue: 150, eyes: "pill", finish: "matte", lobes: 7, tone: "solid", turn: 0.1 },
  { name: "Lagoon", hue: 180, eyes: "square", finish: "glass", lobes: 0, tone: "solid", turn: 0 },
  { name: "Sky", hue: 210, eyes: "dot", finish: "chalk", lobes: 9, tone: "light", turn: 0.3 },
  { name: "Cobalt", hue: 240, eyes: "visor", finish: "metal", lobes: 6, tone: "solid", turn: 0.7 },
  { name: "Plum", hue: 290, eyes: "diamond", finish: "clay", lobes: 5, tone: "solid", turn: 0.5 },
  { name: "Blush", hue: 330, eyes: "dot", finish: "glass", lobes: 8, tone: "solid", turn: 0.2 },
]

export type FaceName = "Ember" | "Copper" | "Marigold" | "Pickle" | "Pine" | "Lagoon" | "Sky" | "Cobalt" | "Plum" | "Blush"

const FACES = Object.fromEntries(READY_FACES.map((f) => [f.name, f])) as Record<FaceName, Face>

export type CoinState =
  | "ready"
  | "thinking"
  | "writing"
  | "tool"
  | "working"
  | "needs"
  | "done"
  | "failed"
  | "listening"
  | "offline"

interface CoinOptions {
  size?: number
  /** Holds every motion, for a coin that sits in a list. */
  still?: boolean
  /** Read out instead of hiding the coin from assistive tech. */
  label?: string
  /** `auto` follows the page's light or dark; the film draws its phone and laptop in one of them. */
  mode?: "auto" | "light" | "dark"
}

/** Eye shapes on the 48 box: width, height, corner, rotation. */
const SHAPES: Record<Eyes, [number, number, number, number]> = {
  pill: [3.6, 7.2, 1.8, 0],
  dot: [4.6, 4.6, 2.3, 0],
  square: [5, 5, 1.1, 0],
  oval: [6.6, 4.2, 2.1, 0],
  diamond: [4.6, 4.6, 0.9, 45],
  line: [6.4, 1.9, 0.95, 0],
  visor: [15.6, 4, 2, 0],
}

/** Each state's pose: eye width and height scale, where they look, and a cut (1 smile, -1 droop). */
const POSE: Record<CoinState, [number, number, number, number]> = {
  ready: [1, 1, 0, 0],
  thinking: [1, 1, -1.8, 0],
  writing: [1, 0.9, 1.4, 0],
  tool: [1.05, 0.5, 0, 0],
  working: [1, 1, 0, 0],
  needs: [1.18, 1.18, 0, 0],
  done: [1.12, 1.12, -0.6, 1],
  failed: [1.05, 1.05, 1.4, -1],
  listening: [1.1, 1.1, 0.6, 0],
  offline: [1.05, 0, 0.6, 0],
}

const r2 = (v: number) => Math.round(v * 100) / 100

/** Yellows and greens go muddy at full chroma, so the hues between them are drawn a little calmer. */
const chroma = (hue: number) => (hue >= 70 && hue <= 130 ? 0.12 : 0.15)

/** The disc's outline: a circle of radius 17 on a 48 box whose edge swells `lobes` times. */
function coinPath(lobes: number, phase: number, amp: number) {
  const points: string[] = []
  for (let i = 0; i < 120; i++) {
    const t = (i / 120) * Math.PI * 2
    const r = 17 * (1 + amp * Math.sin(lobes * t + phase * Math.PI * 2))
    points.push(`${r2(24 + r * Math.sin(t))} ${r2(24 - r * Math.cos(t))}`)
  }
  return `M${points.join(" L")} Z`
}

/** Every colour a coin paints, for one mode. */
function paints(f: Face, state: CoinState, dark: boolean) {
  const h = f.hue
  const C = chroma(h)
  const grey = state === "offline"
  const light = f.tone === "light"
  const col = grey
    ? {
        main: dark ? `oklch(0.5 0.01 ${h})` : `oklch(0.7 0.01 ${h})`,
        pale: dark ? `oklch(0.3 0.006 ${h})` : `oklch(0.93 0.004 ${h})`,
        deep: dark ? `oklch(0.75 0.01 ${h})` : `oklch(0.5 0.01 ${h})`,
        white: dark ? "oklch(0.85 0 0)" : "oklch(0.99 0 0)",
      }
    : {
        main: `oklch(0.56 ${C} ${h})`,
        pale: dark ? `oklch(0.33 ${(C * 0.4).toFixed(3)} ${h})` : `oklch(0.92 ${(C * 0.32).toFixed(3)} ${h})`,
        deep: dark ? `oklch(0.86 ${(C * 0.6).toFixed(3)} ${h})` : `oklch(0.36 ${(C * 0.9).toFixed(3)} ${h})`,
        white: `oklch(0.99 0.01 ${h})`,
      }
  const neonFill = grey
    ? dark
      ? "oklch(0.25 0 0)"
      : "oklch(0.35 0 0)"
    : `oklch(${dark ? 0.2 : 0.26} ${(C * 0.35).toFixed(3)} ${h})`
  const neonInk = grey ? col.pale : `oklch(0.9 ${(C * 0.7).toFixed(3)} ${h})`
  const glassFill = grey
    ? col.pale
    : dark
      ? `oklch(${light ? 0.3 : 0.38} ${(C * 0.6).toFixed(3)} ${h})`
      : `oklch(${light ? 0.94 : 0.88} ${(C * (light ? 0.3 : 0.5)).toFixed(3)} ${h})`
  const fin = f.finish
  const fill = fin === "glass" ? glassFill : fin === "neon" ? neonFill : light ? col.pale : col.main
  return {
    fill,
    edge: fin === "glass" || (light && fin !== "neon" && fin !== "chalk") ? col.main : "none",
    ink: fin === "glass" ? (dark ? col.white : col.deep) : fin === "neon" ? neonInk : light ? col.deep : col.white,
    grain: light ? col.main : col.white,
    neon: grey ? col.main : `oklch(${dark ? 0.78 : 0.68} ${C} ${h})`,
    arc: dark ? col.deep : col.main,
    badgeEdge: dark ? "oklch(0.145 0 0)" : "oklch(1 0 0)",
  }
}

type Paints = ReturnType<typeof paints>

function eye(f: Face, state: CoinState, cx: number, cy: number) {
  const [bw, bh, br, rot] = SHAPES[f.eyes]
  const [fw, fh, dy, cut0] = POSE[state]
  const cut = f.eyes === "visor" ? 0 : cut0
  const ey = cy + dy
  const w = bw * fw
  const h = rot ? bh * fw : Math.max(1.3, bh * fh)
  const r = Math.min(br * fw, h / 2)
  const t = rot
    ? `translate(${r2(cx)} ${r2(ey)}) scale(1 ${r2(Math.max(0.28, fh))}) rotate(${rot}) translate(${r2(-cx)} ${r2(-ey)})`
    : ""
  const off = cut * h * (rot ? 0.75 : 0.52)
  return {
    cx: r2(cx),
    cy: r2(ey),
    x: r2(cx - w / 2),
    y: r2(ey - h / 2),
    w: r2(w),
    h: r2(h),
    r: r2(r),
    t,
    cut: Boolean(cut),
    ct: `translate(0 ${r2(off)})${t ? ` ${t}` : ""}`,
    cw: r2(w + 1.2),
    cx0: r2(cx - w / 2 - 0.6),
  }
}

// Build-time renders and the browser each count from 0, so the prefix keeps
// the hero's ids apart from the server-rendered coins on the same page
const runtime = typeof window === "undefined" ? "s" : "c"
let uid = 0

/** A coin as SVG markup. The names of a face are the app's ready faces. */
export function coinSvg(face: Face | FaceName, state: CoinState = "ready", options: CoinOptions = {}): string {
  const f = typeof face === "string" ? FACES[face] : face
  const { size = 48, still = false, label, mode = "auto" } = options
  const n = ++uid
  const id = (name: string) => `bc${runtime}${n}-${name}`
  const lightPaints = paints(f, state, false)
  const darkPaints = paints(f, state, true)
  // One value per colour: the mode's own, or both when the page decides
  const p = Object.fromEntries(
    (Object.keys(lightPaints) as (keyof Paints)[]).map((k) => {
      const l = lightPaints[k]
      const d = darkPaints[k]
      return [k, mode === "light" ? l : mode === "dark" ? d : l === d ? l : `light-dark(${l}, ${d})`]
    }),
  ) as Paints
  const d = coinPath(f.lobes, f.turn, f.lobes ? 0.075 : 0)
  const fin = f.finish
  // Chalk grain and clay shade need room to read: under 28px they draw plain.
  const fine = size >= 28
  const working = state === "thinking" || state === "writing" || state === "tool" || state === "working"
  const eyes = f.eyes === "visor" ? [eye(f, state, 24, 22.4)] : [eye(f, state, 18.8, 22.4), eye(f, state, 29.2, 22.4)]

  let defs = ""
  if (fin === "metal")
    defs += `<linearGradient id="${id("m")}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".48" stop-color="#000" stop-opacity=".2"/><stop offset=".6" stop-color="#fff" stop-opacity=".38"/><stop offset=".82" stop-color="#000" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".22"/></linearGradient>`
  if (fin === "chalk" && fine)
    defs += `<filter id="${id("g")}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.7" numOctaves="1" seed="5" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -2.6 1.55" result="dots"/><feComposite in="SourceGraphic" in2="dots" operator="in" result="g"/><feComposite in="g" in2="SourceAlpha" operator="in"/></filter><filter id="${id("r")}" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="11" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.6" xChannelSelector="R" yChannelSelector="G"/></filter>`
  if (fin === "neon")
    defs += `<filter id="${id("n")}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur in="SourceGraphic" stdDeviation="1.3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
  if (fin === "clay" && fine)
    defs += `<filter id="${id("c")}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur in="SourceAlpha" stdDeviation="1.7" result="b"/><feOffset in="b" dx="-1.4" dy="-2" result="up"/><feComposite in="SourceAlpha" in2="up" operator="out" result="lo"/><feFlood flood-color="#000" flood-opacity=".24"/><feComposite in2="lo" operator="in" result="shadow"/><feOffset in="b" dx="1.2" dy="1.6" result="dn"/><feComposite in="SourceAlpha" in2="dn" operator="out" result="hi"/><feFlood flood-color="#fff" flood-opacity=".4"/><feComposite in2="hi" operator="in" result="lit"/><feMerge><feMergeNode in="shadow"/><feMergeNode in="lit"/></feMerge></filter>`

  const aria = label ? `role="img" aria-label="${label.replace(/"/g, "&quot;")}"` : 'aria-hidden="true"'
  let s = `<svg class="bc bc-${state}${still ? " bc-still" : ""}" width="${size}" height="${size}" viewBox="0 0 48 48" ${aria}><defs>${defs}</defs>`
  if (state === "needs")
    s += `<circle class="bc-o bc-ring" cx="24" cy="24" r="22.6" fill="none" stroke="oklch(0.55 0.17 255)" stroke-width="2"/>`
  if (working)
    s += `<g class="bc-o bc-arc"><circle cx="24" cy="24" r="22.6" fill="none" style="stroke:${p.arc}" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="30 112" transform="rotate(-90 24 24)"/></g>`
  s += `<g class="bc-o bc-body"${state === "failed" ? ' style="transform:rotate(-7deg)"' : ""}><path d="${d}" style="fill:${p.fill};stroke:${p.edge}" stroke-width="1.5"/>`
  if (fin === "chalk")
    s += `<path d="${d}" style="fill:${p.grain}" fill-opacity=".38"${fine ? ` filter="url(#${id("g")})"` : ""}/><path d="${d}" fill="none" style="stroke:${p.grain}" stroke-opacity=".85" stroke-width="1.3" stroke-linecap="round" stroke-dasharray="6 1.4 3.5 1 8 1.6"${fine ? ` filter="url(#${id("r")})"` : ""} transform="translate(24 24) scale(.9) translate(-24 -24)"/>`
  if (fin === "neon") s += `<path d="${d}" fill="none" style="stroke:${p.neon}" stroke-width="1.7" filter="url(#${id("n")})"/>`
  if (fin === "clay" && fine) s += `<path d="${d}" fill="#000" filter="url(#${id("c")})"/>`
  s +=
    `<g class="bc-look">` +
    eyes
      .map(
        (e) =>
          `<g class="bc-lid" style="transform-origin:${e.cx}px ${e.cy}px"><rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="${e.r}"${e.t ? ` transform="${e.t}"` : ""} style="fill:${p.ink}"/>${
            e.cut ? `<rect x="${e.cx0}" y="${e.y}" width="${e.cw}" height="${e.h}" rx="${e.r}" transform="${e.ct}" style="fill:${p.fill}"/>` : ""
          }</g>`,
      )
      .join("") +
    `</g>`
  if (fin === "glass")
    s += `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width=".9" transform="translate(24 24) scale(.86) translate(-24 -24)"/><path d="M12.6 21.2 A11.6 11.6 0 0 1 20.6 12.9" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="1.8" stroke-linecap="round"/><circle cx="23.6" cy="12.2" r=".95" fill="#fff" fill-opacity=".9"/><ellipse cx="28.5" cy="35.6" rx="6.2" ry="1.7" fill="#fff" fill-opacity=".4"/>`
  if (fin === "metal") s += `<path d="${d}" fill="url(#${id("m")})"/>`
  s += `</g>`
  if (state === "failed" || state === "done")
    s += `<circle cx="39.5" cy="39.5" r="5" fill="${state === "failed" ? "oklch(0.58 0.2 27)" : "oklch(0.55 0.17 255)"}" style="stroke:${p.badgeEdge}" stroke-width="2"/>`
  return `${s}</svg>`
}
