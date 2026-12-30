import { createHmac } from "node:crypto"
import { isIP } from "node:net"
import { a2aProfile, readA2a, writeA2a, type A2aPushRecord } from "./store.ts"

/**
 * True for an address this host must never be aimed at: a loopback or link-local one — on a default
 * install that is its own door — and the cloud metadata services.
 */
function refusedHost(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase()
  if (host === "localhost" || host.endsWith(".localhost")) return true
  if (host === "metadata.google.internal") return true
  const version = isIP(host)
  if (version === 4) {
    const [first, second] = host.split(".").map(Number)
    if (first === 127 || first === 0) return true
    // 169.254.0.0/16 is link-local, and the cloud metadata services live at its 169.254.169.254.
    if (first === 169 && second === 254) return true
    return false
  }
  if (version === 6) {
    if (host === "::1" || host === "::") return true
    if (host.startsWith("fe80")) return true
    // A v4 address written as a v6 one is the v4 address, and gets the v4 answer.
    if (host.startsWith("::ffff:")) return refusedHost(host.slice("::ffff:".length))
    return false
  }
  // A name is not resolved here, so a name that points inward is the resolver's to refuse.
  return false
}

/**
 * Where a peer's callback may point. A loopback callback is refused, which on a default install is
 * this host's own door: a peer must not be able to aim a finished task at it. A bind widened with
 * `GOTS_SERVE_HOST` is not refused here, and does not need to be — a callback carries no bearer
 * token, so the door answers 401 rather than taking the task (ADR 0350).
 */
export function callbackAllowed(raw: unknown): boolean {
  if (typeof raw !== "string") return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false
  if (url.username || url.password) return false
  return !refusedHost(url.hostname)
}

/** The signature a peer checks: the body's bytes, keyed by the token it already holds. */
export function signCallback(body: string, token: string): string {
  return createHmac("sha256", token).update(body, "utf8").digest("hex")
}

export async function setPush(
  home: string,
  profile: string,
  taskId: string,
  url: string,
): Promise<A2aPushRecord> {
  const record: A2aPushRecord = { url, createdAt: Date.now() }
  await writeA2a(home, (file) => {
    const held = a2aProfile(file, profile)
    file.profiles[profile] = { ...held, push: { ...held.push, [taskId]: record } }
  })
  return record
}

export async function getPush(
  home: string,
  profile: string,
  taskId: string,
): Promise<A2aPushRecord | null> {
  const file = await readA2a(home)
  return a2aProfile(file, profile).push[taskId] ?? null
}

export async function listPushes(
  home: string,
  profile: string,
): Promise<Record<string, A2aPushRecord>> {
  const file = await readA2a(home)
  return a2aProfile(file, profile).push
}

export async function deletePush(home: string, profile: string, taskId: string): Promise<boolean> {
  const file = await readA2a(home)
  if (!a2aProfile(file, profile).push[taskId]) return false
  await writeA2a(home, (next) => {
    const held = a2aProfile(next, profile)
    const push = { ...held.push }
    delete push[taskId]
    next.profiles[profile] = { ...held, push }
  })
  return true
}

/**
 * One callback, once: the task's body, signed, then the config is gone. A callback that fails is
 * reported to nobody, because the peer's answer is already behind it and the run stands.
 */
export async function notifyTaskEnd(
  home: string,
  profile: string,
  taskId: string,
  task: unknown,
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  const record = await getPush(home, profile, taskId)
  if (!record) return false
  const body = JSON.stringify({ jsonrpc: "2.0", id: taskId, result: { task } })
  try {
    const answer = await fetchFn(record.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-A2A-Signature": signCallback(body, token),
      },
      body,
      signal: AbortSignal.timeout(10_000),
    })
    if (answer.ok) await deletePush(home, profile, taskId)
  } catch {
    return false
  }
  return true
}
