import QRCode from "qrcode"
import {
  SCHEMA_VERSION,
  type AgentKind,
  type DetectedAgent,
  type HostConfig,
  type ProfileConfig,
} from "../model/types.ts"
import { allowedOrigins, deepLink, httpWarning, normalizeExactAddress } from "../model/url.ts"
import { generateKey, HostStore } from "../store/host-store.ts"
import { agentDisplayName, detectInstalledAgents } from "./agents.ts"

export interface RunLinkOptions {
  home: string
  url: string
  origins: string[]
  defaultAgent?: AgentKind
  /**
   * What the reader calls each bot this link serves (`--name`), by profile name, with `default`
   * naming the bot on the root. A name is only ever the display name: the profile's own name and
   * address never move (ADR 0348).
   */
  names?: Record<string, string>
  detectAgents?: () => Promise<DetectedAgent[]>
}

export interface RunLinkResult {
  config: HostConfig
  profiles: ProfileConfig[]
  defaultKey: string
  deepLink: string
  qr: string
  warning: string
  httpNotice?: string
}

function chooseDefault(detected: DetectedAgent[], preferred?: AgentKind): AgentKind {
  if (preferred && detected.some((a) => a.kind === preferred)) {
    return preferred
  }
  if (detected.some((a) => a.kind === "claude")) return "claude"
  return detected[0].kind
}

export function profileBaseUrl(hostUrl: string, profileName: string): string {
  const base = hostUrl.replace(/\/+$/, "")
  return profileName === "default"
    ? `${base}/v1`
    : `${base}/p/${encodeURIComponent(profileName)}/v1`
}

export async function runLink(options: RunLinkOptions): Promise<RunLinkResult> {
  const normalizedUrl = normalizeExactAddress(options.url)
  if (!normalizedUrl) {
    throw new Error(
      `Invalid URL: ${options.url}. Expected an http(s) URL like https://box.example.`,
    )
  }

  const store = await HostStore.open(options.home)
  const existingConfig = await store.readConfig()
  const detected = await (options.detectAgents ?? detectInstalledAgents)()

  let profiles: ProfileConfig[]
  if (existingConfig && existingConfig.profiles.length > 0) {
    // Keep the stored default and existing profile names immutable so bot ids never shift.
    profiles = [...existingConfig.profiles]
    for (const agent of detected) {
      if (!profiles.some((p) => p.agent === agent.kind)) {
        profiles.push({
          name: agent.kind,
          agent: agent.kind,
          displayName: agentDisplayName(agent.kind),
          previousNames: [],
        })
      }
    }
  } else {
    if (detected.length === 0) {
      throw new Error(
        "No supported agent found on PATH. Install Claude Code (`claude`) or Codex (`codex`).",
      )
    }
    const defaultKind = chooseDefault(detected, options.defaultAgent)
    profiles = [
      {
        name: "default",
        agent: defaultKind,
        displayName: agentDisplayName(defaultKind),
        previousNames: [],
      },
      ...detected
        .filter((a) => a.kind !== defaultKind)
        .map((a) => ({
          name: a.kind,
          agent: a.kind,
          displayName: agentDisplayName(a.kind),
          previousNames: [],
        })),
    ]
  }

  // `--name` is what the reader calls the bots this host serves. The profile's own name stays the
  // address it serves at, so its row, its key and its chats stay where they are (ADR 0348).
  const names = options.names ?? {}
  const served = profiles.map((p) => p.name)
  for (const whose of Object.keys(names)) {
    if (!served.includes(whose)) {
      throw new Error(
        `--name names '${whose}', which this link doesn't serve (${served.join(", ")}).`,
      )
    }
  }
  if (Object.keys(names).length > 0) {
    profiles = profiles.map((p) => (names[p.name] ? { ...p, displayName: names[p.name] } : p))
  }

  const origins = allowedOrigins([...(existingConfig?.origins ?? []), ...options.origins])
  const config: HostConfig = {
    schema: SCHEMA_VERSION,
    url: normalizedUrl,
    origins,
    profiles,
  }
  await store.writeConfig(config)

  const keysFile = await store.readKeys()
  const nextKeys = { ...keysFile.keys }
  for (const profile of profiles) {
    if (!nextKeys[profile.name]) {
      nextKeys[profile.name] = generateKey()
    }
  }
  await store.writeKeys({ schema: SCHEMA_VERSION, keys: nextKeys })

  const defaultKey = nextKeys.default
  const link = deepLink(normalizedUrl, defaultKey)
  const qr = await QRCode.toString(link, { type: "terminal", small: true })
  const warning = "Warning: This link and QR code contain your API credential. Keep them private."
  const httpNotice = httpWarning(normalizedUrl)

  return {
    config,
    profiles,
    defaultKey,
    deepLink: link,
    qr,
    warning,
    ...(httpNotice ? { httpNotice } : {}),
  }
}

/**
 * What `gots link --json` prints, for a program that links this host for its user (the Mac app,
 * `app-next/src-tauri/local-host`): the address and default key the app links with, and the
 * profiles. It carries the key, so it goes to the program's pipe and nowhere else.
 */
export function linkJson(result: RunLinkResult): string {
  return JSON.stringify({
    url: result.config.url,
    key: result.defaultKey,
    deepLink: result.deepLink,
    profiles: result.profiles.map((p) => ({ name: p.name, agent: p.agent })),
  })
}

export async function rotateKeys(home: string): Promise<Record<string, string>> {
  const store = await HostStore.open(home)
  const config = await store.readConfig()
  if (!config || config.profiles.length === 0) {
    throw new Error("This host is not linked yet. Run `gots link` first.")
  }
  const nextKeys: Record<string, string> = {}
  for (const profile of config.profiles) {
    nextKeys[profile.name] = generateKey()
  }
  await store.writeKeys({ schema: SCHEMA_VERSION, keys: nextKeys })
  return nextKeys
}

export async function resolveLinkUrl(options: {
  explicitUrl?: string
  assumeYes: boolean
  isTTY: boolean
  prompt: (question: string) => Promise<string>
}): Promise<string> {
  if (options.explicitUrl !== undefined) return options.explicitUrl
  if (!options.isTTY || options.assumeYes) {
    throw new Error(
      "--url is required when running non-interactively (for example: gots link --url https://my-machine.ts.net). gots serve binds 127.0.0.1:8765 by default, so point a reverse proxy or tunnel at it.",
    )
  }
  const answer = (
    await options.prompt(
      "Public HTTPS URL for this host (a reverse proxy or tunnel must point at 127.0.0.1:8765 unless GOTS_SERVE_HOST says otherwise): ",
    )
  ).trim()
  if (!answer) {
    throw new Error(
      "A host URL is required. gots serve binds 127.0.0.1:8765 by default, so pass your reverse proxy or tunnel URL.",
    )
  }
  return answer
}
