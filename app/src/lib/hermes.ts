import { hostOriginUrl, pluginRoot, serverRoot } from "@/lib/host-url"
import { isNative } from "@/lib/platform"
import { hostRequest } from "@/lib/plugin-request"
import type { AskOptions } from "@/lib/net-watch"
import { NoNetwork } from "@/lib/reach"

/**
 * The few calls to a bot's own Hermes host that setup needs: whether it answers, and renaming its
 * profile through the Gots plugin (`plugin/profiles.py`). Chat comes in milestone 3.
 */

export interface HermesConfig {
  baseUrl: string
  apiKey: string
}

export class HermesError extends Error {
  readonly status?: number
  readonly code?: string

  constructor(message: string, status?: number, code?: string) {
    super(message)
    this.name = "HermesError"
    this.status = status
    this.code = code
  }
}

const PROFILE_WRITE_TIMEOUT_MS = 20_000

function headers(config: HermesConfig): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" }
  if (config.apiKey) h.Authorization = `Bearer ${config.apiKey}`
  return h
}

function networkHint(url: string) {
  const insecure = url.startsWith("http://")
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(url)
  if (insecure && !local && !isNative() && window.location.protocol === "https:") {
    return "Can’t reach Hermes. This page is HTTPS, so the browser blocks plain-HTTP hosts."
  }
  return "Can’t reach Hermes. Check it’s running."
}

async function request(
  config: HermesConfig,
  url: string,
  init: RequestInit,
  options: AskOptions = {},
) {
  let response: Response
  try {
    // The one host request the app makes, so a device with no network is refused before anything is
    // sent and this host is marked away or back by what came of it (`reach.ts`, ADR 0291).
    response = await hostRequest(config, url, init, options)
  } catch (error) {
    if (error instanceof DOMException && ["AbortError", "TimeoutError"].includes(error.name))
      throw error
    if (error instanceof NoNetwork) throw error
    throw new HermesError(networkHint(url))
  }
  if (!response.ok) {
    let message: string | undefined
    let code: string | undefined
    try {
      const body = await response.json()
      if (typeof body?.error?.code === "string") code = body.error.code
      const said = typeof body?.error === "string" ? body.error : body?.error?.message
      message = said ?? body?.message
    } catch {
      // Not JSON.
    }
    if (!message && response.status === 401) message = "Hermes rejected the API key."
    throw new HermesError(
      message ? String(message) : `Hermes returned ${response.status}`,
      response.status,
      code,
    )
  }
  return response
}

export async function checkHealth(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(
    config,
    `${serverRoot(config.baseUrl)}/health`,
    {
      headers: headers(config),
      signal,
    },
    { probe: true },
  )
  return response.json().catch(() => ({}))
}

/**
 * Whether this bot answers: an authenticated read that proves the host and its key, falling back to
 * the keyless `/health` for a host with no Gots plugin route.
 */
export async function checkBot(config: HermesConfig, signal?: AbortSignal) {
  const response = await hostRequest(
    config,
    `${pluginRoot(config.baseUrl)}/info`,
    {
      headers: headers(config),
      signal,
    },
    { probe: true },
  )
  if (response.ok) {
    await response.body?.cancel().catch(() => undefined)
    return
  }
  if (response.status === 404) {
    await response.body?.cancel().catch(() => undefined)
    return checkHealth(config, signal)
  }
  let message: string | undefined
  try {
    const body = await response.json()
    message = typeof body?.error === "string" ? body.error : (body?.error?.message ?? body?.message)
  } catch {
    // Not JSON.
  }
  if (!message && response.status === 401) message = "Hermes rejected the API key."
  throw new HermesError(
    message ? String(message) : `Hermes returned ${response.status}`,
    response.status,
  )
}

/**
 * The profile a bot is, and whether it is its host's default one: both live in `host-url.ts`, where
 * the address rules are, so a reader that cannot import this module — the unit tier's own rules —
 * answers with the same words. Re-exported here because this is where callers have always found them.
 */
export { isDefaultProfile, profileSlugOf } from "@/lib/host-url"

/** API base URL (`/v1`) for a profile served on the same host. */
export function profileBaseUrl(hostBaseUrl: string, slug: string): string {
  const root = hostOriginUrl(hostBaseUrl)
  const clean = slug.trim().toLowerCase()
  return clean === "default" ? `${root}/v1` : `${root}/p/${encodeURIComponent(clean)}/v1`
}

export interface HostProfileRenamed {
  name: string
  display_name?: string
  bot_id?: string | null
  base_url?: string | null
}

/** Renames a Hermes profile, or sets `default`'s display name, through the Gots plugin. */
export async function renameHostProfile(
  config: HermesConfig,
  input: { name?: string; newName: string },
): Promise<HostProfileRenamed> {
  const response = await request(config, `${pluginRoot(config.baseUrl)}/profiles/rename`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      ...(input.name ? { name: input.name } : {}),
      new_name: input.newName,
    }),
    signal: AbortSignal.timeout(PROFILE_WRITE_TIMEOUT_MS),
  })
  return (await response.json()) as HostProfileRenamed
}

export interface HostProfileCreated {
  name: string
  /** Whether the host linked the new profile for Gots. */
  linked?: boolean
  base_url?: string | null
  api_key?: string | null
}

/** Makes a new Hermes profile on a bot's host, through the Gots plugin (`provision_profile`). */
export async function createHostProfile(
  config: HermesConfig,
  input: { name: string; description?: string },
): Promise<HostProfileCreated> {
  const response = await request(config, `${pluginRoot(config.baseUrl)}/profiles`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      name: input.name,
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    }),
    signal: AbortSignal.timeout(PROFILE_WRITE_TIMEOUT_MS),
  })
  return (await response.json()) as HostProfileCreated
}

/** A message part in the OpenAI vision shape, which both `/v1/runs` and chat completions take. */
export type ContentPart =
  { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }
/** A session the agent delegated to with `delegate_task`, from Hermes's store via the plugin. */
export interface DelegatedAgent {
  id: string
  goal: string
  model: string | null
  /** Unix seconds. */
  startedAt: number | null
  endedAt: number | null
  toolCalls: number
  status: "running" | "done" | "stopped" | "failed"
  /**
   * Why a stop this device asked for didn't happen, in the host's words. Kept on the device, from
   * the answer to that press: the host's own row says nothing about a stop it refused.
   */
  stopReason?: string
}
