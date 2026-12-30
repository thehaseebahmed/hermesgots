/**
 * A canvas on the Android home screen (ADR 0233): the link a pinned shortcut opens, the path the
 * app reads it into, and the icon the shortcut wears — the canvas's chosen mark on the app's navy
 * plate, or the frame every unmarked canvas draws.
 *
 * The rules stay here rather than in the menu or the link handler, so the mark a row draws, the mark
 * a picker offers and the mark a home-screen icon carries are read from one place. app-next routes a
 * canvas under its bot, so the link carries the bot's id as well as the canvas's.
 *
 * Pure but for the drawing (`shortcutIcon` and the plugin call), so `scripts/test-canvas-shortcut.mjs`
 * runs the link and the mark as rules.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

import type { HostCanvas } from "./canvas-host.ts"
import { isNative } from "./platform.ts"

/** The plugin's registration name, as `MainActivity` registers it. */
const PLUGIN = "HomeShortcut"

interface HomeShortcutPlugin {
  /** Pins one shortcut, or refuses with the launcher's or this build's own words. */
  pin(options: { id: string; bot: string; label: string; icon?: string }): Promise<void>
}

const HomeShortcut = registerPlugin<HomeShortcutPlugin>(PLUGIN)

/** The query parameter that says a canvas was opened from its own icon, not from the app. */
export const STANDALONE = "standalone"

/** The mark an unmarked canvas wears: the frame every row drew before a mark could be chosen. */
export const DEFAULT_MARK = "frame"

/**
 * Whether a canvas address stands as its own app: the one flag the shortcut writes, and the one rule
 * the canvas's screens and the shell's chrome read it by (ADR 0233).
 */
export function standsAlone(params: URLSearchParams): boolean {
  return params.get(STANDALONE) === "1"
}

/**
 * The same address with the standing taken out — every other parameter kept where it was — or
 * nothing at all where the address does not stand alone. A standing is the shortcut's own visit, so
 * this is what the app draws itself again on once that visit is over: the canvas stays on screen and
 * the chrome that leads back into the app comes back with it (ADR 0233).
 */
export function standinglessAddress(path: string, search: string): string | undefined {
  const params = new URLSearchParams(search)
  if (!standsAlone(params)) return undefined
  params.delete(STANDALONE)
  const rest = params.toString()
  return rest ? `${path}?${rest}` : path
}

/** A mark, read: an icon of that name, or one emoji. */
export type Mark = { kind: "icon"; name: string } | { kind: "emoji"; glyph: string }

/** What a canvas's shortcut draws in its one slot: the record's emoji, or one lucide icon's name. */
export type ShortcutMark = Mark

/** An icon's name, as lucide writes one: lower case, hyphenated, and nothing else. */
const ICON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * What a stored mark draws, or nothing when the canvas has none. A word is no mark: the host refuses
 * one, and a record holding one draws the frame rather than spelling it out in the icon.
 */
export function readMark(raw: string | undefined): Mark | undefined {
  if (!raw) return undefined
  if (ICON_NAME.test(raw)) return { kind: "icon", name: raw }
  if (/[\p{L}\p{N}\s]/u.test(raw)) return undefined
  return { kind: "emoji", glyph: raw }
}

/** Which mark a canvas's icon draws, with the frame for a canvas that never chose one. */
export function shortcutMark(mark: string | undefined): ShortcutMark {
  return readMark(mark) ?? { kind: "icon", name: DEFAULT_MARK }
}

/**
 * The path a link opens, or nothing when the address is no canvas's: the bot's canvas page carrying
 * the one flag that says it stands as its own app. Exactly `gots://canvas?id=…&bot=…` — another
 * scheme or host is another module's link, and the first handler to take it ends it.
 */
export function canvasShortcutPath(url: string | undefined | null): string | undefined {
  if (!url) return undefined
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return undefined
  }
  if (parsed.protocol !== "gots:" || parsed.host !== "canvas") return undefined
  const id = parsed.searchParams.get("id")
  const bot = parsed.searchParams.get("bot")
  if (!id || !bot) return undefined
  return `/bot/${encodeURIComponent(bot)}/canvas/${encodeURIComponent(id)}?${STANDALONE}=1`
}

/**
 * Whether this build can pin one: the Android app, whose bridge carries `HomeShortcut`. The web and
 * an APK from before the plugin draw no row rather than one that could only fail.
 */
export function canPinCanvas(): boolean {
  return isNative() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable(PLUGIN)
}

/** One lucide icon's own geometry, as the core package keeps it. */
type IconNode = readonly [tag: string, attrs: Record<string, string | number>][]

let nodes: Map<string, IconNode> | undefined

/** `AlarmClockMinus` as `alarm-clock-minus`: lucide names an icon as a component. */
function markName(component: string): string {
  return component
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/([a-zA-Z])([0-9])/g, "$1-$2")
    .replace(/([0-9])([a-zA-Z])/g, "$1-$2")
    .toLowerCase()
}

/**
 * Every lucide icon by the name a record stores. Asked for only when a shortcut is drawn, since the
 * set is a chunk of its own and no other screen needs it.
 */
async function iconNodes(): Promise<Map<string, IconNode>> {
  if (nodes) return nodes
  const { icons } = await import("lucide")
  const found = new Map<string, IconNode>()
  for (const [component, node] of Object.entries(icons as unknown as Record<string, IconNode>)) {
    const name = markName(component)
    // First one wins, the same rule the picker's set keeps: two components spelling one name would
    // make a stored mark ambiguous.
    if (!found.has(name)) found.set(name, node)
  }
  nodes = found
  return found
}

const SVG_ATTRS =
  'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#e2e8f0" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" color="#e2e8f0"'

/** An attribute as XML reads it: a quote or a bracket in a value would end the tag early. */
function escapeAttr(value: string | number): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}

/**
 * One mark as a standalone SVG document, at lucide's own 24-unit viewBox: the plate is the page's,
 * and the phone takes the two together as a PNG.
 */
export async function shortcutSvg(name: string): Promise<string> {
  const found = await iconNodes()
  // A name from a build that shipped an icon this one carries not is no mark: the frame stands.
  const node = found.get(name) ?? found.get(DEFAULT_MARK) ?? []
  const body = node
    .map(([tag, attrs]) => {
      const drawn = Object.entries(attrs)
        .filter(([key]) => key !== "key")
        .map(([key, value]) => `${key}="${escapeAttr(value)}"`)
        .join(" ")
      return `<${tag}${drawn ? ` ${drawn}` : ""}/>`
    })
    .join("")
  return `<svg ${SVG_ATTRS}>${body}</svg>`
}

/** A rounded square, drawn without `roundRect` so an older WebView draws it the same. */
function plate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + width - radius, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius)
  ctx.lineTo(x + width, y + height - radius)
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  ctx.lineTo(x + radius, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

/** The SVG as an image the canvas can draw. */
function svgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("That mark couldn't be drawn."))
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

/** The side of the PNG a shortcut is handed: a launcher's 108dp at a dense screen's scale. */
const SIDE = 384

/**
 * The icon a canvas's shortcut wears, as a PNG data URL: the app icon's navy plate, and the canvas's
 * mark on it in light ink. Nothing at all where a canvas can't be drawn — a page with no 2D context —
 * since the phone's own icon is a better fallback than a blank plate.
 */
export async function shortcutIcon(mark: string | undefined): Promise<string | undefined> {
  if (typeof document === "undefined") return undefined
  const chosen = shortcutMark(mark)
  const canvas = document.createElement("canvas")
  canvas.width = SIDE
  canvas.height = SIDE
  const ctx = canvas.getContext("2d")
  if (!ctx) return undefined
  // The app's launcher icon is this navy: a canvas's icon belongs to the same family, and a home
  // screen's icon is not the app's theme, so it stays navy in a light app too.
  const navy = ctx.createLinearGradient(0, 0, SIDE, SIDE)
  navy.addColorStop(0, "#172033")
  navy.addColorStop(1, "#05070d")
  ctx.fillStyle = navy
  plate(ctx, 0, 0, SIDE, SIDE, Math.round(SIDE * 0.22))
  ctx.fill()
  if (chosen.kind === "emoji") {
    ctx.font = `${Math.round(SIDE * 0.55)}px "Noto Color Emoji", "Apple Color Emoji", sans-serif`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillStyle = "#f8fafc"
    ctx.fillText(chosen.glyph, SIDE / 2, SIDE / 2 + SIDE * 0.02)
  } else {
    const inset = Math.round(SIDE * 0.22)
    const image = await svgImage(await shortcutSvg(chosen.name))
    ctx.drawImage(image, inset, inset, SIDE - inset * 2, SIDE - inset * 2)
  }
  return canvas.toDataURL("image/png")
}

/**
 * Pins a canvas to the phone's home screen. The label is the canvas's own name, the id and bot are
 * the canvas's, so pinning again updates the icon a rename or a re-mark made stale. A refusal is the
 * plugin's or the launcher's to word, and the caller says it.
 */
export async function pinCanvasShortcut(
  canvas: Pick<HostCanvas, "id" | "title" | "mark">,
  botId: string,
) {
  if (!canPinCanvas()) throw new Error("This app can't add shortcuts to your home screen.")
  const icon = await shortcutIcon(canvas.mark)
  await HomeShortcut.pin({
    id: canvas.id,
    bot: botId,
    label: canvas.title.trim() || "Canvas",
    ...(icon ? { icon } : {}),
  })
}
