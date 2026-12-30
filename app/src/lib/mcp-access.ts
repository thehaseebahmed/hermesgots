/**
 * Signing in to an MCP server: the host starts the flow and answers the address to open, the
 * provider sends the browser back to this site's `/mcp/callback/<server>`, and the address it ended
 * on goes back to the host, which finishes the grant.
 *
 * The provider hands back only its `state`, so which bot a flow was started for is kept on this
 * device under it. A browser with no such record (the phone's or the Mac's own, where the app started the flow)
 * hands the whole address to the app through `gots://mcp?url=`.
 */
import { db } from "@/lib/db"
import { MCP_ACCESS_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { readLocal, writeLocal } from "@/lib/local"
import { PluginRefused, pluginCall, type HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"

/** The path the plugin builds the return address under (`mcp._page`). */
export const RETURN_PATH = "/mcp/callback"

interface Flow {
  profileId: string
  /** The server it was started for, which the return address has to name too. */
  name: string
  at: number
}

const KEY = "mcp-flows"
/** A provider's authorization lives minutes, so an older record is a browser that never came back. */
const KEPT_MS = 60 * 60_000

function flows(): Record<string, Flow> {
  try {
    const held = JSON.parse(readLocal(KEY) ?? "{}") as Record<string, Partial<Flow> | null>
    return Object.fromEntries(
      Object.entries(held).filter(
        (one): one is [string, Flow] =>
          typeof one[1]?.profileId === "string" &&
          typeof one[1].name === "string" &&
          typeof one[1].at === "number" &&
          Date.now() - one[1].at < KEPT_MS,
      ),
    )
  } catch {
    return {}
  }
}

const keep = (all: Record<string, Flow>) =>
  writeLocal(KEY, Object.keys(all).length ? JSON.stringify(all) : null)

const read = (address: string) => (URL.canParse(address) ? new URL(address) : undefined)
const isWeb = (url: URL) => url.protocol === "https:" || url.protocol === "http:"

/**
 * Starts a sign-in and answers the address to open, or null where the access the host holds still
 * works and there is nothing to open.
 */
export async function startSignIn(
  host: HostConnection,
  profileId: string,
  name: string,
  site: string,
): Promise<string | null> {
  const body = await pluginCall<{ object?: { access?: { url?: unknown } } }>(
    host,
    `/mcp/${encodeURIComponent(name)}/access`,
    { body: { site }, signal: AbortSignal.timeout(MCP_ACCESS_MS) },
  )
  const address = body.object?.access?.url
  const url = typeof address === "string" ? read(address) : undefined
  // The address comes from the server's own metadata, so nothing but a web page is ever opened.
  if (!url || !isWeb(url)) return null
  const state = url.searchParams.get("state")
  if (state) keep({ ...flows(), [state]: { profileId, name, at: Date.now() } })
  return url.href
}

/** The server and state a return address names, or nothing when it isn't one. */
export function returnOf(address: string): { name: string; state: string } | undefined {
  const url = read(address)
  if (!url || !isWeb(url)) return undefined
  const at = url.pathname.lastIndexOf(`${RETURN_PATH}/`)
  const segment = at < 0 ? "" : url.pathname.slice(at + RETURN_PATH.length + 1)
  const state = url.searchParams.get("state")
  if (!segment || segment.includes("/") || !state) return undefined
  try {
    return { name: decodeURIComponent(segment), state }
  } catch {
    return undefined
  }
}

/** The link that hands a return address to the app, and the address back out of one. */
export const handoffFor = (address: string) => `gots://mcp?url=${encodeURIComponent(address)}`
export function handedOver(link: string): string | undefined {
  const url = read(link)
  return url?.protocol === "gots:" && url.host === "mcp"
    ? (url.searchParams.get("url") ?? undefined)
    : undefined
}

export type Delivery =
  | { kind: "landed"; profileId: string; name: string }
  /** This device started no such flow, or it is too old. */
  | { kind: "unclaimed" }
  | { kind: "refused"; said: string }
  /** The host judged nothing, so the same address can be tried again. */
  | { kind: "unreachable"; said: string }

/** Finishes the flow a return address belongs to, on the bot it was started for. */
export async function deliverSignIn(address: string): Promise<Delivery> {
  const back = returnOf(address)
  const flow = back && flows()[back.state]
  const profile = flow && (await db.profiles.get(flow.profileId))
  if (!back || !flow || !profile) return { kind: "unclaimed" }
  if (flow.name !== back.name)
    return { kind: "refused", said: "That address isn’t the one this sign-in ends on." }
  let answer: Delivery = { kind: "landed", profileId: profile.id, name: flow.name }
  try {
    await pluginCall(
      { baseUrl: profile.baseUrl, apiKey: profile.apiKey },
      `/mcp/${encodeURIComponent(flow.name)}/access/callback`,
      { body: { url: address }, signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) },
    )
  } catch (error) {
    // A timeout or the host's own failure spent nothing: the code is good for the rest of its window.
    if (!(error instanceof PluginRefused) || error.status >= 500)
      return { kind: "unreachable", said: words(error, "The host didn’t answer.") }
    answer = { kind: "refused", said: error.message }
  }
  const { [back.state]: _done, ...rest } = flows()
  keep(rest)
  return answer
}
