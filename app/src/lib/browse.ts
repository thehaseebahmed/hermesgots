/**
 * The bot's tabs in your own Chrome, as its host's Gots plugin answers them (`/browse`,
 * `plugin/browse_view.py`): how browse is there, each open tab, who is driving it, and what a stuck
 * bot asked for. Import-free so a unit test can drive it.
 */
export const BROWSE_FEATURE = "browse"

export type BrowseMode = "builtin" | "alongside" | "browse"
export type BrowseStatus =
  "ready" | "no_browser" | "not_paired" | "stopped" | "not_installed" | "unknown"

export interface BrowseTab {
  id: number
  url: string
  title: string
  /** One of your own tabs, handed over from browse's button in Chrome. */
  lent: boolean
  /** You are driving it, and the bot stays out. */
  held: boolean
  /** What the bot is stuck on there, and the chat it asked in. */
  waiting?: { message: string; session: string }
}

export interface BrowseRecord {
  mode: BrowseMode
  status: BrowseStatus
  tabs: BrowseTab[]
}

export interface BrowseFrame extends BrowseTab {
  /** Names the picture, so the next ask can say which one it already has. */
  frame: string
  /** A data URL, or undefined where the picture hasn't changed. */
  image?: string
  width: number
  height: number
}

/** What a tap focused in the page, where it was somewhere to type. */
export interface BrowseField {
  label: string
  multiline: boolean
  secret: boolean
}

export type BrowseAction =
  | { type: "click"; x: number; y: number }
  | { type: "scroll"; x: number; y: number; dy: number }
  | { type: "text"; text: string }
  | { type: "key"; key: "Enter" | "Backspace" | "Tab" | "Escape" }
  | { type: "go"; url: string }
  | { type: "back" }
  | { type: "forward" }
  | { type: "reload" }
  /** Gives the page this size in place of its window's, until the tab is given back. */
  | { type: "fit"; width: number; height: number }

const MODES: readonly BrowseMode[] = ["builtin", "alongside", "browse"]
const STATUSES: readonly BrowseStatus[] = [
  "ready",
  "no_browser",
  "not_paired",
  "stopped",
  "not_installed",
]

const object = (value: unknown) =>
  (value && typeof value === "object" ? value : {}) as Record<string, unknown>
const text = (value: unknown) => (typeof value === "string" ? value : "")
const size = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0)

export function browseTab(body: unknown): BrowseTab | undefined {
  const raw = object(body)
  if (typeof raw.tab !== "number") return undefined
  const waiting = object(raw.waiting)
  return {
    id: raw.tab,
    url: text(raw.url),
    title: text(raw.title),
    lent: raw.lent === true,
    held: raw.control === "human",
    ...(text(waiting.message)
      ? { waiting: { message: text(waiting.message), session: text(waiting.session) } }
      : {}),
  }
}

/** An answer nobody can read is a bot that doesn't use your Chrome. */
export function browseRecord(body: unknown): BrowseRecord {
  const raw = object(body)
  return {
    mode: MODES.find((one) => one === raw.mode) ?? "builtin",
    status: STATUSES.find((one) => one === raw.status) ?? "unknown",
    tabs: (Array.isArray(raw.tabs) ? raw.tabs : []).flatMap((one) => browseTab(one) ?? []),
  }
}

export function browseFrame(body: unknown): BrowseFrame | undefined {
  const raw = object(body)
  const tab = browseTab(raw)
  if (!tab || !text(raw.id)) return undefined
  return {
    ...tab,
    frame: text(raw.id),
    ...(text(raw.image) ? { image: `data:image/jpeg;base64,${text(raw.image)}` } : {}),
    width: size(raw.width),
    height: size(raw.height),
  }
}

export function browseField(body: unknown): BrowseField | undefined {
  const raw = object(object(body).field)
  if (typeof raw.label !== "string") return undefined
  return { label: raw.label, multiline: raw.multiline === true, secret: raw.secret === true }
}

export function browseLine(status: BrowseStatus) {
  switch (status) {
    case "ready":
      return "Connected"
    case "no_browser":
      return "Your Chrome isn’t connected"
    case "not_paired":
      return "No Chrome is paired yet"
    case "stopped":
      return "browse isn’t running on its host"
    case "not_installed":
      return "browse isn’t installed on its host"
    default:
      return "Not checked yet"
  }
}

/** What browse is, in its makers’ words. */
export const BROWSE_URL = "https://github.com/anomalyco/browse"

/** Whether the bot can set it up with you, in a chat that opens on `SETUP_PROMPT`. */
export const needsSetup = (status: BrowseStatus) =>
  status === "not_installed" || status === "not_paired"

/**
 * browse's own words for an agent ("Set up browse so you can use my Chrome", its README), with what
 * Gots needs on top: no MCP entry, which would hand the bot a second set of tools that no hold
 * stops, and a pairing code that is sent before the command waiting on it ends the turn.
 */
export const SETUP_PROMPT = `Set up browse on the computer Hermes runs on, so you can use my Chrome.

1. If your terminal is a sandbox and not that computer, stop and tell me.
2. Run \`npx -y @opencode/browse install --agent none --no-open --no-wait\`. Don't add browse as an MCP server, even if it says to: Gots already gives you its tools.
3. Send me the Chrome Web Store link it prints, ask whether my Chrome is on that computer or another one, and wait for my answer.
4. Same computer: run \`~/.local/bin/browse pair --wait-seconds 1\`. It prints a pairing code and then says pairing isn't confirmed, which is fine. Another computer: run the command from step 2 again with \`--remote\`. That link isn't encrypted, so check with me first that both are on Tailscale or a network I trust.
5. Send me the code, the relay address if there is one, and where to enter them. The code works once, within 10 minutes.
6. When I say it's done, run \`~/.local/bin/browse status\` and tell me if my Chrome is connected.`

/** What puts that right, where it is something you do. */
export function browseFix(status: BrowseStatus) {
  switch (status) {
    case "no_browser":
      return "Open Chrome and it reconnects by itself"
    case "stopped":
      return "Run browse status there"
    default:
      return undefined
  }
}

export const tabName = (tab: { title: string; url: string }) =>
  tab.title || siteOf(tab.url) || "Untitled page"

export function siteOf(url: string) {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/**
 * What was typed as an address: a site with no scheme gets https, one on the computer itself http, and
 * anything but the web is no address.
 */
export function addressOf(typed: string) {
  const words = typed.trim()
  if (!words) return undefined
  const schemed = /^[a-z][a-z\d+.-]*:/i.test(words) && !/^[^/]+:\d/.test(words)
  const scheme = /^(localhost|127\.0\.0\.1)([:/]|$)/i.test(words) ? "http" : "https"
  const url = schemed ? words : `${scheme}://${words}`
  try {
    const { protocol, host } = new URL(url)
    return (protocol === "http:" || protocol === "https:") && host ? url : undefined
  } catch {
    return undefined
  }
}

/** Whether a call is one of the bot's in your Chrome, which its chat draws live while it works. */
export const browsesChrome = (tool: string) => tool.startsWith("browse_")

/** The tool a stuck bot calls to have you take a tab over. */
export const HANDOFF_TOOL = "browse_handoff"

/** What a `browse_handoff` call asked you for, and in which tab. A refused call is no hand-off. */
export function handOffOf(result: string | undefined) {
  try {
    const said = object(JSON.parse(result ?? ""))
    if (said.waiting !== true || typeof said.tab !== "number" || !text(said.message))
      return undefined
    return { tab: said.tab, message: text(said.message) }
  } catch {
    return undefined
  }
}

// ── the picture under a finger ───────────────────────────────────────────────────────────────────

export interface Size {
  width: number
  height: number
}

/** Where the page sits in its box: `scale` is box pixels to a page pixel, `x` and `y` its corner. */
export interface View {
  scale: number
  x: number
  y: number
}

export const MAX_SCALE = 3

/** The whole page in the box, centred. */
export function fitView(box: Size, page: Size): View {
  const scale = Math.min(box.width / page.width, box.height / page.height)
  return clampView({ scale, x: 0, y: 0 }, box, page)
}

/** The page as wide as its box, with the point a finger last touched in sight where it is taller. */
export function fillView(box: Size, page: Size, touched?: { x: number; y: number }): View {
  const scale = box.width / page.width
  return clampView({ scale, x: 0, y: touched ? box.height / 2 - touched.y * scale : 0 }, box, page)
}

/** The same closeness in a box that changed size, with the touched point in its middle. */
export function lookAt(view: View, touched: { x: number; y: number }, box: Size, page: Size): View {
  const { scale } = view
  const x = box.width / 2 - touched.x * scale
  return clampView({ scale, x, y: box.height / 2 - touched.y * scale }, box, page)
}

/** Keeps the page in its box: never smaller than fits, never dragged off an edge, centred where it is narrower. */
export function clampView(view: View, box: Size, page: Size): View {
  const least = Math.min(box.width / page.width, box.height / page.height)
  const scale = Math.min(Math.max(view.scale, least), Math.max(MAX_SCALE, least))
  const along = (at: number, room: number, long: number) =>
    long <= room ? (room - long) / 2 : Math.min(0, Math.max(room - long, at))
  return {
    scale,
    x: along(view.x, box.width, page.width * scale),
    y: along(view.y, box.height, page.height * scale),
  }
}

/** Zooms about a point in the box, which stays under the finger. */
export function zoomView(
  view: View,
  scale: number,
  at: { x: number; y: number },
  box: Size,
  page: Size,
) {
  const least = Math.min(box.width / page.width, box.height / page.height)
  const next = Math.min(Math.max(scale, least), Math.max(MAX_SCALE, least))
  const by = next / view.scale
  return clampView(
    { scale: next, x: at.x - (at.x - view.x) * by, y: at.y - (at.y - view.y) * by },
    box,
    page,
  )
}

/**
 * A finger dragged by `dx`, `dy`: it moves the picture first, and what is left at the picture's top or
 * bottom edge scrolls the page itself, in page pixels.
 */
export function dragView(view: View, dx: number, dy: number, box: Size, page: Size) {
  const next = clampView({ ...view, x: view.x + dx, y: view.y + dy }, box, page)
  return { view: next, scroll: -(dy - (next.y - view.y)) / next.scale }
}

/** The page's own pixel under a point in the box, or undefined off the page. */
export function pointIn(view: View, at: { x: number; y: number }, page: Size) {
  const x = (at.x - view.x) / view.scale
  const y = (at.y - view.y) / view.scale
  if (x < 0 || y < 0 || x >= page.width || y >= page.height) return undefined
  return { x: Math.round(x), y: Math.round(y) }
}
