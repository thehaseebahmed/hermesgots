/**
 * Incoming `gots://link?url=&key=` host links, held in memory until the person confirms them.
 *
 * A deep link arrives from outside the app, so nothing is fetched, written or linked on arrival;
 * the confirmation screen reads the target origin, scheme and sync/account impact from here.
 *
 * Runtime imports stay `.ts`-explicit and DOM-free so `scripts/test-host-link.mjs` runs this module
 * directly under `node --experimental-strip-types`.
 */
import { normalizeHostAddress, parseHostLink } from "./link-host.ts"
import { schemeOf } from "./host-url.ts"
import type { SyncServerRecord } from "./setup-step.ts"

export const LINK_CONFIRM_PATH = "/link/confirm"

export interface PendingHostLink {
  url: string
  key: string
}

export interface HostLinkSummary {
  origin: string
  address: string
  plainHttp: boolean
  schemeLabel: string
  syncImpact: string
  sharesAccount: boolean
}

let pending: PendingHostLink | null = null

/** Holds a valid `gots://link?url=&key=` target in memory without making any request or write. */
export function receiveHostLink(link: string): boolean {
  const parsed = parseHostLink(link)
  if (!parsed) return false
  pending = parsed
  return true
}

/** Reads the incoming host link awaiting confirmation, if any. */
export function peekPendingHostLink(): PendingHostLink | null {
  return pending
}

/** Drops the pending host link (or only `target`, so a newer arrival is never cleared even with the same values). */
export function clearPendingHostLink(target?: PendingHostLink): void {
  if (!target || pending === target) {
    pending = null
  }
}

/**
 * Summarizes the target origin, transport security, sync-group and account impact to confirm.
 * Omitted schemes normalize to HTTPS and stay pinned to HTTPS on confirm; an HTTP-only host must
 * carry `http://` explicitly in the deep link.
 */
export function describeHostLink(
  input: PendingHostLink,
  context: { syncServer: SyncServerRecord | null; signedIn: boolean },
): HostLinkSummary | null {
  const address = normalizeHostAddress(input.url)
  if (!address) return null
  const origin = new URL(address).origin
  const plainHttp = schemeOf(input.url) === "http"
  const current = context.syncServer ? normalizeHostAddress(context.syncServer.url) : undefined
  const syncImpact = context.syncServer
    ? `Joins sync group with ${current ? new URL(current).origin : context.syncServer.url}`
    : "Becomes this device’s sync server"
  return {
    origin,
    address,
    plainHttp,
    schemeLabel: plainHttp ? "HTTP (unencrypted)" : "HTTPS",
    syncImpact,
    sharesAccount: context.signedIn,
  }
}
