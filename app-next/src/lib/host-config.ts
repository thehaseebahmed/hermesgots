/**
 * A bot's Hermes settings, read and written through its Gots plugin: the host's config tabs, one
 * route per tab, each answering the same block of fields, values and defaults (the plugin's
 * general.py). The routes are today's app's (`app/src/lib/hermes.ts`); General and Delegation keep
 * the addresses older plugins serve.
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import {
  BROWSER_PAGE,
  DELEGATION_PAGE,
  GENERAL_PAGE,
  readGeneral,
  STT_PAGE,
  TERMINAL_PAGE,
  TTS_PAGE,
  VAULT_PAGE,
} from "@/lib/general-settings"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"

/**
 * Each tab: where it is read, the field its answer sits under, its name, what it holds (today's
 * app's subtitle), the feature it needs, and the address segment it opens at under the profile
 * (today's app's, so Browser doesn't meet the profile's own Browser tab).
 */
export const CONFIG_TABS = {
  general: {
    path: "/general",
    field: "general",
    title: "General",
    sub: "Limits, session timeouts and updates",
    feature: GENERAL_PAGE,
    segment: "general",
  },
  terminal: {
    path: "/config/terminal",
    field: "config",
    title: "Terminal",
    sub: "Where its commands run",
    feature: TERMINAL_PAGE,
    segment: "terminal",
  },
  delegation: {
    path: "/delegation-settings",
    field: "delegation",
    title: "Delegation",
    sub: "Subagent limits and approvals",
    feature: DELEGATION_PAGE,
    segment: "delegation",
  },
  browser: {
    path: "/config/browser",
    field: "config",
    title: "Browser",
    sub: "Timeouts, the engine and its profiles",
    feature: BROWSER_PAGE,
    segment: "browser-settings",
  },
  tts: {
    path: "/config/tts",
    field: "config",
    title: "Text-to-speech",
    sub: "The voice it speaks with",
    feature: TTS_PAGE,
    segment: "text-to-speech",
  },
  stt: {
    path: "/config/stt",
    field: "config",
    title: "Speech-to-text",
    sub: "How it hears you",
    feature: STT_PAGE,
    segment: "speech-to-text",
  },
  vault: {
    path: "/config/vault",
    field: "config",
    title: "Vault",
    sub: "The password managers it can read",
    feature: VAULT_PAGE,
    segment: "vault",
  },
} as const

export type ConfigTab = keyof typeof CONFIG_TABS

export const CONFIG_TAB_IDS = Object.keys(CONFIG_TABS) as ConfigTab[]

/** The tab an address segment opens, if it is one of them. */
export const configTabAt = (segment: string | undefined): ConfigTab | undefined =>
  CONFIG_TAB_IDS.find((tab) => CONFIG_TABS[tab].segment === segment)

/** The tab's block, or undefined where the host answered without one. */
export async function readConfig(host: HostConnection, tab: ConfigTab, signal?: AbortSignal) {
  const { path, field } = CONFIG_TABS[tab]
  const answer = await pluginCall<Record<string, unknown>>(host, path, { signal })
  return readGeneral(answer?.[field] ?? null)
}

/**
 * Writes one key in the bot's own `config.yaml`, or clears it back to the host's default with
 * `null`, and answers the host's fresh block. The host refuses a key the page may not write.
 */
export async function writeConfig(
  host: HostConnection,
  tab: ConfigTab,
  key: string,
  value: unknown,
) {
  const { path, field } = CONFIG_TABS[tab]
  const answer = await pluginCall<Record<string, unknown>>(host, path, {
    body: { key, value },
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return readGeneral(answer?.[field] ?? null)
}
