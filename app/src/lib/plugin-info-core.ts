/**
 * What a bot's Gots plugin says it can do (`GET /info`, its `features`), asked once a few minutes per
 * server. A control backed by a feature the host doesn't advertise stays hidden, so the app works
 * against older plugins without asking a route that isn't there.
 *
 * This lower layer holds the plugin's answer and refusal without the host stream hook, so the host
 * stream can ask `/info` without importing the hook that follows it.
 */
import type { Profile } from "@/lib/db"
import { READ_TIMEOUT_MS, SAFETY_MS } from "@/lib/freshness"
import { readAnswer } from "@/lib/host-answers"
import { HostRefusal } from "@/lib/host-refusal"
import { hostOriginUrl, isDefaultProfile, pluginRoot } from "@/lib/host-url"
import { hostRequest, readRefusal } from "@/lib/plugin-request"
import { onReconnect } from "@/lib/reach"

export interface HostConnection {
  baseUrl: string
  apiKey: string
}

/** How long one answer stands before the next ask. */
const KEPT_MS = SAFETY_MS

/** The profile a host connection stands for, so its change frames find the bot they are about. */
export function hostProfileOf(
  profiles: readonly Profile[] | undefined,
  host: HostConnection | undefined,
): Profile | undefined {
  if (!host || !profiles?.length) return undefined
  const exact = profiles.find((one) => one.baseUrl === host.baseUrl && one.apiKey === host.apiKey)
  if (exact) return exact
  const origin = hostOriginUrl(host.baseUrl)
  return (
    profiles.find((one) => hostOriginUrl(one.baseUrl) === origin && isDefaultProfile(one)) ??
    profiles.find((one) => hostOriginUrl(one.baseUrl) === origin)
  )
}

export type HostRuntime = "claude" | "codex"

/**
 * Whether the host can speak a reply aloud. Hermes (a host with no runtime) does; a Gots CLI host
 * does only when `/info` lists the `speak` feature, so an older CLI host whose route is missing
 * keeps Read it aloud hidden. A call also needs the host's `continuous_talk` feature. Unknown while
 * the answer is still on its way, which offers them as before.
 */
export function hostSpeaks(info: PluginInfo | null | undefined): boolean {
  return !info?.runtime || Boolean(info.features.includes("speak"))
}

/** What `/info` says: the features, and the host's own words for why it can't show a browser. */
export interface PluginInfo {
  features: string[]
  /** The plugin's own version, as its `plugin.yaml` names it. */
  version?: string
  /** Optional runtime reported by the Gots CLI; absent means Hermes. */
  runtime?: HostRuntime
  browserReason?: string
  /** Whether Research can run on the host, its words where it can't, and whether a mission can be
   *  written with another model than the bot's own. */
  /** Research's state; `models` and `providers` say whether a rewrite may pick each. */
  research?: { ready: boolean; reason: string; models: boolean; providers: boolean }
  /**
   * The profiles this connection may seat in a new room (`rooms.seatable`); absent where the host
   * names none, an older host whose picker holds no bot back (ADR 0128).
   */
  roomSeats?: string[]
}

/**
 * What a notice tells an out-of-date host to update: gots on a Gots CLI host, which names its
 * runtime, and the Gots plugin on Hermes. Every "Update … on <host>" notice reads it from here.
 */
export function updateTarget(info: Pick<PluginInfo, "runtime"> | null | undefined): string {
  return info?.runtime ? "gots" : "the Gots plugin"
}

export class PluginRefused extends HostRefusal {
  /** The host's own name for the refusal, where it gives one: a canvas's consent hold is one. */
  readonly code?: string
  /** The sync server a `another_group` refusal names, where the host gives one. */
  readonly syncServer?: string
  constructor(message: string, status: number, code?: string, syncServer?: string) {
    super(message, status)
    this.name = "PluginRefused"
    if (code) this.code = code
    if (syncServer) this.syncServer = syncServer
  }
}

const answers = new Map<string, { at: number; info: Promise<PluginInfo | undefined> }>()

/**
 * What the host says it can do, as it says it. A host that doesn't answer at all is no features, and
 * the copy this device kept stands in for that answer; a host that refused says so, in the plugin's
 * own words, and a copy is never drawn over a refusal.
 */
async function readPluginInfo(host: HostConnection): Promise<PluginInfo> {
  const response = await hostRequest(host, `${pluginRoot(host.baseUrl)}/info`, {
    headers: host.apiKey ? { Authorization: `Bearer ${host.apiKey}` } : {},
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  // A host without `/info` (a 404) is an older plugin and has no features.
  if (response.status === 404) return { features: [] }
  if (!response.ok) {
    const { message } = await readRefusal(response)
    throw new PluginRefused(message ?? `The host answered ${response.status}.`, response.status)
  }
  const body = (await response.json()) as {
    features?: unknown
    version?: unknown
    runtime?: unknown
    browser_reason?: unknown
    rooms?: { seatable?: unknown }
    research?: {
      ready?: unknown
      reason?: unknown
      writers?: { model?: unknown; provider?: unknown }
    }
  }
  const reason = typeof body.browser_reason === "string" ? body.browser_reason.trim() : ""
  const version = typeof body.version === "string" ? body.version.trim() : ""
  const runtime: HostRuntime | undefined =
    body.runtime === "claude" || body.runtime === "codex" ? body.runtime : undefined
  const research = body.research && typeof body.research === "object" ? body.research : undefined
  const seatable = body.rooms && typeof body.rooms === "object" ? body.rooms.seatable : undefined
  return {
    features: Array.isArray(body.features)
      ? body.features.filter((f): f is string => typeof f === "string")
      : [],
    ...(version ? { version } : {}),
    ...(runtime ? { runtime } : {}),
    ...(reason ? { browserReason: reason } : {}),
    ...(Array.isArray(seatable)
      ? { roomSeats: seatable.filter((one): one is string => typeof one === "string") }
      : {}),
    ...(research
      ? {
          research: {
            ready: research.ready !== false,
            reason: typeof research.reason === "string" ? research.reason : "",
            models: research.writers?.model === true,
            providers: research.writers?.provider === true,
          },
        }
      : {}),
  }
}

// What a host advertised is kept on the device, so a cold offline boot still knows which screens it
// may offer; and a read the device could not make is asked again the moment its network is back.
onReconnect(() => answers.clear())

/** The plugin's answer, or undefined when the host didn't answer. */
export function pluginInfo(host: HostConnection): Promise<PluginInfo | undefined> {
  const key = `${host.baseUrl}\n${host.apiKey}`
  const kept = answers.get(key)
  if (kept && Date.now() - kept.at < KEPT_MS) return kept.info
  const info = readAnswer(host.baseUrl, "plugin", "info", () => readPluginInfo(host), {
    ask: "user",
  })
    .then((answer) => {
      // A copy that stood in is not kept for the memo's window: the host is asked again as soon as
      // the hold on it is up, rather than answering stale capabilities for another five minutes.
      if (answer.kept && answers.get(key)?.info === info) answers.delete(key)
      return answer.value
    })
    .catch(() => {
      // A miss is asked again next time, rather than kept as a host with no features for minutes.
      if (answers.get(key)?.info === info) answers.delete(key)
      return undefined
    })
  answers.set(key, { at: Date.now(), info })
  return info
}

/** The plugin's features, or undefined when the host didn't answer. */
export async function pluginFeatures(host: HostConnection): Promise<string[] | undefined> {
  return (await pluginInfo(host))?.features
}

/** Forgets every kept capability answer, so the next read asks the host again. */
export function forgetPluginInfo(host?: HostConnection) {
  if (!host) {
    answers.clear()
    return
  }
  answers.delete(`${host.baseUrl}\n${host.apiKey}`)
}

/** Whether the bot's plugin advertises one feature; false while it can't say. */
export async function hasFeature(host: HostConnection, feature: string): Promise<boolean> {
  return Boolean((await pluginFeatures(host))?.includes(feature))
}
