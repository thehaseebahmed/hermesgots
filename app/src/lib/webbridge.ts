/**
 * How a bot browses, as its host's Gots plugin answers it (`/webbridge`): the built-in browser
 * alone, Kimi WebBridge (your own Chrome) beside it, or WebBridge alone, with WebBridge's address,
 * whether page scripts may run, and how its daemon answered. No runtime imports, so a unit test can
 * drive it; the record is `app/src/lib/hermes.ts`'s.
 */
import type { BrowseMode } from "./browse"

export const WEBBRIDGE_FEATURE = "webbridge"

export type WebBridgeMode = "builtin" | "alongside" | "webbridge"
export type WebBridgeState =
  "ready" | "no_extension" | "daemon_down" | "unreachable" | "not_webbridge" | "unknown"

export interface WebBridgeRecord {
  mode: WebBridgeMode
  url: string
  scripts: boolean
  defaultUrl: string
  status: { state: WebBridgeState; version: string | null; update: boolean }
}

export type WebBridgeChange = Partial<Pick<WebBridgeRecord, "mode" | "url" | "scripts">>

/** The daemon's own loopback port, where the bot set no address. */
export const WEBBRIDGE_DEFAULT_URL = "http://127.0.0.1:10086"

const MODES: readonly WebBridgeMode[] = ["builtin", "alongside", "webbridge"]
const STATES: readonly WebBridgeState[] = [
  "ready",
  "no_extension",
  "daemon_down",
  "unreachable",
  "not_webbridge",
  "unknown",
]

/**
 * The host's answer as the page draws it. Anything unreadable reads as the built-in browser alone,
 * as the plugin falls back, so a bot is never shown holding your Chrome on an answer nobody can read.
 * A `null` status means the host didn't ask its daemon, so the last answer stands.
 */
export function webBridgeRecord(body: unknown, last?: WebBridgeRecord["status"]): WebBridgeRecord {
  const held = (body ?? {}) as Record<string, unknown>
  if (held.status == null && last)
    return { ...webBridgeRecord({ ...held, status: {} }), status: last }
  const status = (held.status ?? {}) as Record<string, unknown>
  const defaultUrl = typeof held.default_url === "string" ? held.default_url : WEBBRIDGE_DEFAULT_URL
  return {
    mode: MODES.find((one) => one === held.mode) ?? "builtin",
    url: typeof held.url === "string" && held.url ? held.url : defaultUrl,
    scripts: held.scripts === true,
    defaultUrl,
    status: {
      state: STATES.find((one) => one === status.state) ?? "unknown",
      version: typeof status.version === "string" ? status.version : null,
      update: status.update === true,
    },
  }
}

export const BROWSER_MODES: { id: WebBridgeMode; label: string; short: string; detail: string }[] =
  [
    {
      id: "builtin",
      label: "Hermes’s browser",
      short: "Hermes",
      detail: "A headless browser on its host",
    },
    {
      id: "alongside",
      label: "Hermes & Your Chrome",
      short: "Hermes & Your Chrome",
      detail: "Your Chrome for sign-ins, Hermes for the rest",
    },
    {
      id: "webbridge",
      label: "Your Chrome only",
      short: "Your Chrome",
      detail: "Hermes’s browser tools off",
    },
  ]

export const modeShort = (mode: WebBridgeMode) =>
  BROWSER_MODES.find((one) => one.id === mode)?.short ?? "Hermes"

/** The words the Devices tab's Browser row gives the mode it is set to. */
export const modeLabel = (mode: WebBridgeMode) =>
  BROWSER_MODES.find((one) => one.id === mode)?.label ?? "Hermes’s browser"

/** The mode a bot shows, from its WebBridge setting and browse's view of it. */
export function shownMode(webBridge: WebBridgeMode, browse?: BrowseMode): WebBridgeMode {
  if (browse === "browse") return "webbridge"
  if (browse && browse !== "builtin") return browse
  return webBridge
}

/** Which way it reaches your Chrome: browse, or Kimi WebBridge. */
export function shownBridge(webBridge: WebBridgeMode, browse?: BrowseMode): "browse" | "webbridge" {
  return browse !== undefined && (browse !== "builtin" || !usesChrome(webBridge))
    ? "browse"
    : "webbridge"
}

export const usesChrome = (mode: WebBridgeMode) => mode !== "builtin"

export function daemonLine(state: WebBridgeState, version: string | null) {
  switch (state) {
    case "ready":
      return version ? `Connected, ${version}` : "Connected"
    case "no_extension":
      return "Chrome’s extension isn’t connected"
    case "daemon_down":
      return "WebBridge isn’t running on your computer"
    case "unreachable":
      return "Can’t reach this address"
    case "not_webbridge":
      return "Something other than WebBridge answers here"
    default:
      return "Not checked yet"
  }
}
