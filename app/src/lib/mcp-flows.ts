// The Server access flows this browser started, kept for the site's return page to read — and the
// one delivery both that page and the `gots://mcp` handoff finish a flow through.
//
// A provider returns the browser to `<site>/mcp/callback/<name>`, and that page learns only the
// server's name from its address: which bot started the flow is this browser's own business, so it is
// recorded here when the flow starts and taken away once the Host has answered for it. The record is
// filed by the flow's `state` — the one value a provider appends to the return address untouched —
// which is also what the Host checks the address against, so a page that finds no record here has
// nothing it can honestly post.
import { db } from "@/lib/db"
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { deliverMcpAccess, HermesError } from "@/lib/hermes"

/** What the return page needs to finish a flow: the bot that started it, and the server it is for. */
export interface McpFlowRecord {
  profileId: string
  /** The server the flow was started for, which the return address's own path has to name too. */
  name: string
  /** When it was recorded, so a flow whose browser never came back is let go of. */
  at: number
}

/** One key for every flow this browser has started, as `state -> record`. */
const KEY = "gots-mcp-flows"

/**
 * How long a record is kept: a provider's authorization lives minutes, and the Host stops waiting for
 * the callback long before this, so anything older is a browser that never came back.
 */
const KEEP_MS = 60 * 60 * 1000

function store(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage
  } catch {
    // A browser that refuses the storage (a locked-down webview) keeps no flows; nothing breaks.
    return undefined
  }
}

/** Every record this browser holds, without the ones that have aged out or can't be read. */
function readAll(): Record<string, McpFlowRecord> {
  const storage = store()
  if (!storage) return {}
  let raw: unknown
  try {
    raw = JSON.parse(storage.getItem(KEY) ?? "{}")
  } catch {
    return {}
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const now = Date.now()
  const kept: Record<string, McpFlowRecord> = {}
  for (const [state, value] of Object.entries(raw as Record<string, unknown>)) {
    const record = value as Partial<McpFlowRecord> | null
    if (typeof record?.profileId !== "string" || typeof record?.name !== "string") continue
    if (typeof record.at !== "number" || now - record.at > KEEP_MS) continue
    kept[state] = { profileId: record.profileId, name: record.name, at: record.at }
  }
  return kept
}

function write(all: Record<string, McpFlowRecord>) {
  const storage = store()
  if (!storage) return
  try {
    if (Object.keys(all).length === 0) storage.removeItem(KEY)
    else storage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Full or refused: the flow's page then has no record, which is what it already says.
  }
}

/**
 * Records a flow this browser just started. A start whose URL names no state has nothing a return
 * address could be matched to, so nothing is recorded for it.
 */
export function rememberFlow(state: string | undefined, record: McpFlowRecord) {
  if (!state) return
  write({ ...readAll(), [state]: record })
}

/** The flow a return address belongs to, read and left where it is for another attempt at it. */
function flowAt(state: string | undefined): McpFlowRecord | undefined {
  if (!state) return undefined
  return readAll()[state]
}

/** Lets go of one flow's record: the Host has answered for it, so no attempt can need it again. */
function forgetFlow(state: string | undefined) {
  if (!state) return
  const all = readAll()
  if (!(state in all)) return
  delete all[state]
  write(all)
}

/**
 * How a delivery ended: the grant landed on the bot the flow was started for; no bot of this device
 * holds its record (aged out, or gone from this browser, so there is no connection left to post over);
 * the Host read the address and refused it; or the address never reached the Host, so nothing was
 * decided and the flow is still here to try again.
 */
export type McpDelivery =
  | { kind: "landed"; profileId: string }
  | { kind: "unclaimed" }
  | { kind: "refused"; reason: string }
  | { kind: "unreachable"; reason: string }

/**
 * Whether the Host's own answer is the last word on an address: it took it (2xx) or refused it (a
 * 4xx). A 5xx is the host failing at its own job rather than judging the address, so it leaves the
 * flow where a request that never landed does — there for another go.
 */
function judgedByHost(failure: unknown): failure is HermesError {
  return failure instanceof HermesError && failure.status !== undefined && failure.status < 500
}

/**
 * Finishes the flow a return address names: the record this browser holds for it, the bot that record
 * points at on this device, and the address posted to that bot's Host under the one write timeout.
 *
 * The record is taken only once the Host has answered for it. A request that timed out or never
 * reached the host has spent nothing — the code it carries is good for the rest of the flow's window —
 * so the record stays and the answer says so, which is the difference between a flaky network and a
 * grant lost to it.
 *
 * This is the whole delivery, in one place, so the site's return page and the `gots://mcp` handoff
 * can't disagree about which flow is taken, how long the write is given, or how a failure is worded.
 */
export async function deliverFlow(
  state: string | undefined,
  name: string,
  url: string,
): Promise<McpDelivery> {
  const flow = flowAt(state)
  if (!flow) return { kind: "unclaimed" }
  // The address names the server on its path and the record names the one the flow was started for:
  // an address naming another is not this flow's page, so it is refused and the record kept.
  if (flow.name !== name)
    return { kind: "refused", reason: "That address isn't the one this Server access ends on." }
  const profile = await db.profiles.get(flow.profileId)
  if (!profile) return { kind: "unclaimed" }
  try {
    await deliverMcpAccess(
      { baseUrl: profile.baseUrl, apiKey: profile.apiKey },
      name,
      url,
      AbortSignal.timeout(WRITE_TIMEOUT_MS),
    )
  } catch (error) {
    if (!judgedByHost(error))
      return {
        kind: "unreachable",
        reason: error instanceof Error ? error.message : "Hermes didn't answer.",
      }
    forgetFlow(state)
    return { kind: "refused", reason: error.message }
  }
  forgetFlow(state)
  return { kind: "landed", profileId: profile.id }
}
