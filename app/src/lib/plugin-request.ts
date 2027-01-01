/**
 * The one request shape to a bot's host — the plugin's routes and Hermes's own — through the seam in
 * `net-watch.ts`. Import-free but for pure siblings, so unit tests can load it directly.
 *
 * A device with no network is not asked to wait: the request is refused here at once, and the host
 * is noted as away or back by what came of it (`reach.ts`, ADR 0291). Every caller that asks a host
 * goes through `hostRequest`, so one that reaches for `ask` or `fetch` on its own escapes every
 * screen's offline behaviour — `scripts/test-offline-contract.mjs` fails the gates on one.
 */
import { READ_TIMEOUT_MS } from "./freshness.ts"
import { pluginRoot } from "./host-url.ts"
import { ask, type AskOptions } from "./net-watch.ts"
import { NoNetwork, deviceHasNoNetwork, noteAnswer, noteAway } from "./reach.ts"

export interface PluginHost {
  baseUrl: string
  apiKey?: string
}

export interface PluginRequestOptions {
  body?: BodyInit
  type?: string
  method?: string
  signal?: AbortSignal
  keepalive?: boolean
  background?: boolean
}

/**
 * One request to a bot's host, returning the response whether it is ok or not. A device with no
 * network is refused before anything is sent; a host that answered nothing is marked away, and any
 * answer at all — a refusal included — marks it back.
 */
export async function hostRequest(
  host: PluginHost,
  url: string,
  init: RequestInit,
  options: AskOptions = {},
): Promise<Response> {
  if (deviceHasNoNetwork()) throw new NoNetwork()
  let response: Response
  try {
    response = await ask(url, init, options.background ? { background: true } : undefined)
  } catch (error) {
    // Nothing answered — a timeout or a dropped connection — so the host is away rather than refused.
    if (!(error instanceof DOMException && error.name === "AbortError")) noteAway(host)
    throw error
  }
  noteAnswer(host)
  return response
}

/** One request to a bot's plugin, returning the response whether it is ok or not. */
export function pluginRequest(
  host: PluginHost,
  path: string,
  { body, type, method, signal, keepalive, background }: PluginRequestOptions = {},
): Promise<Response> {
  return hostRequest(
    host,
    `${pluginRoot(host.baseUrl)}${path}`,
    {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        ...(host.apiKey ? { Authorization: `Bearer ${host.apiKey}` } : {}),
        ...(type ? { "Content-Type": type } : {}),
      },
      ...(body === undefined ? {} : { body }),
      ...(keepalive ? { keepalive: true } : {}),
      signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
    },
    background === undefined ? {} : { background },
  )
}

export interface RefusalDetails {
  message?: string
  code?: string
  syncServer?: string
}

/** The words, code and sync server a refused plugin response carries, where it carries any. */
export async function readRefusal(response: Response): Promise<RefusalDetails> {
  try {
    const answer = (await response.json()) as {
      error?: string | { message?: string; code?: unknown }
      syncServer?: unknown
    }
    const message = typeof answer.error === "string" ? answer.error : answer.error?.message
    const named = typeof answer.error === "object" ? answer.error?.code : undefined
    return {
      message,
      code: typeof named === "string" && named ? named : undefined,
      syncServer:
        typeof answer.syncServer === "string" && answer.syncServer ? answer.syncServer : undefined,
    }
  } catch {
    // Not JSON.
    return {}
  }
}
