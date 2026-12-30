import {
  getWebBridge,
  setWebBridge,
  WEBBRIDGE_DEFAULT_URL,
  type WebBridgeMode,
  type WebBridgeRecord,
  type WebBridgeState,
} from "@/lib/hermes"
import { useHostRecord, type HostRoute } from "@/lib/host-record"

/** A host setting, since the tools it switches run there with the app closed. */
export const WEBBRIDGE_FEATURE = "webbridge"

export const WEBBRIDGE: HostRoute<WebBridgeRecord> = {
  feature: WEBBRIDGE_FEATURE,
  label: "the bot's browser",
  read: (server, signal) => getWebBridge(server, signal),
  write: (server, record, signal) =>
    setWebBridge(
      server,
      record.change ?? { mode: record.mode, url: record.url, scripts: record.scripts },
      signal,
      record.status,
    ),
}

export const WEBBRIDGE_INITIAL: WebBridgeRecord = {
  mode: "builtin",
  url: WEBBRIDGE_DEFAULT_URL,
  scripts: false,
  defaultUrl: WEBBRIDGE_DEFAULT_URL,
  status: { state: "unknown", version: null, update: false },
}

export const BROWSER_MODES: { id: WebBridgeMode; label: string; short: string; detail: string }[] =
  [
    {
      id: "builtin",
      label: "Built-in browser",
      short: "Built-in",
      detail: "A headless browser on the bot's host",
    },
    {
      id: "alongside",
      label: "Kimi WebBridge alongside built-in",
      short: "Kimi WebBridge and built-in",
      detail: "Your Chrome for logins, built-in for the rest",
    },
    {
      id: "webbridge",
      label: "Kimi WebBridge only",
      short: "Kimi WebBridge",
      detail: "Your Chrome only; built-in tools off",
    },
  ]

export function modeShort(mode: WebBridgeMode) {
  return BROWSER_MODES.find((one) => one.id === mode)?.short ?? "Built-in"
}

export const usesWebBridge = (mode: WebBridgeMode) => mode !== "builtin"

export function daemonLine(state: WebBridgeState, version: string | null) {
  switch (state) {
    case "ready":
      return version ? `Connected, ${version}` : "Connected"
    case "no_extension":
      return "Chrome's extension isn't connected"
    case "daemon_down":
      return "WebBridge isn't running on your computer"
    case "unreachable":
      return "Can't reach this address"
    case "not_webbridge":
      return "Something other than WebBridge answers here"
    default:
      return "Not checked yet"
  }
}

export function useWebBridge(profile: { baseUrl: string; apiKey: string } | null | undefined) {
  return useHostRecord(profile, WEBBRIDGE, WEBBRIDGE_INITIAL)
}
