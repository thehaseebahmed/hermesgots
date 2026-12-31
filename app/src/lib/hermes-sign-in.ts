/**
 * Linking a host with its Hermes sign-in (ADR 0363, ADR 0364): ask the host where to sign in, keep
 * one pending sign-in on this device, and trade the code that comes back for the host's key.
 *
 * Its runtime imports are import-free, so `scripts/test-hermes-sign-in.mjs` runs it under
 * `node --experimental-strip-types`.
 */
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "./freshness.ts"
import { pluginRoot } from "./host-url.ts"
import { HostLinkError, hostLinkValues, normalizeHostAddress } from "./link-host.ts"
import { readLocal, writeLocal } from "./local.ts"

/** Where a sign-in comes back to in the Android and desktop apps (`link.DEEP_LINK` in the plugin). */
export const LINK_RETURN_URL = "gots://link"

/** The web app's screen a sign-in comes back to (`signin.RETURN_PATH` in the plugin). */
export const LINK_RETURN_PATH = "/link/return"

/** What the person reads for each way a sign-in can't go on. A host's own text is never shown. */
export const SIGN_IN_WORDS = {
  hermes_too_old: "Signing in needs Hermes 1.0 or newer. Use the QR code or API key.",
  no_sign_in: "This host has no Hermes sign-in. Run `hermes gots link` on it.",
  webapp_off: "Hermes' web interface is off or private. Run `hermes gots link` on the host.",
  webapp_unreachable: "Hermes' web interface does not answer. Restart the gateway.",
  unsupported: "This host cannot sign in with Hermes. Use the QR code or API key.",
  unreachable: "Couldn’t reach the host.",
  no_browser: "Couldn’t open the browser.",
  refused: "The host couldn’t sign you in.",
  start_again: "Start the sign-in again on this device.",
  too_many_attempts: "Too many attempts. Try again shortly.",
  no_key: "Run `hermes gots link` on this host, then try again.",
} as const

export type SignInCode = keyof typeof SIGN_IN_WORDS

export class SignInError extends Error {
  readonly code: SignInCode
  constructor(code: SignInCode) {
    super(SIGN_IN_WORDS[code])
    this.name = "SignInError"
    this.code = code
  }
}

/** The reasons the plugin's address route answers (`signin.py`). */
const REASONS: SignInCode[] = ["hermes_too_old", "no_sign_in", "webapp_off", "webapp_unreachable"]

const PAGE = "/dashboard-plugins/gots/signin.html"
const PENDING_KEY = "hermes-sign-in"
const PENDING_MS = 15 * 60_000

interface Pending {
  address: string
  state: string
  secret: string
  at: number
}

/** A return this device started: what to trade, and where. */
export interface SignInClaim {
  address: string
  state: string
  code: string
}

export type SignInReturn =
  | { kind: "refused" }
  | { kind: "ready"; claim: SignInClaim }
  /** The host that signed the person in calls itself `named`, not the address they typed. */
  | { kind: "ask"; claim: SignInClaim; named: string }

let returned = ""

/** Takes a return's fragment off the address bar, before anything can read or send it. */
export function takeSignInReturn(): string {
  if (location.pathname === LINK_RETURN_PATH && location.hash) {
    returned = location.hash.slice(1)
    history.replaceState(history.state, "", location.pathname)
  }
  return returned
}

/** Takes a sign-in's return out of a `gots://link` address, so no route has to carry its code. */
export function receiveSignInReturn(link: string): boolean {
  const values = hostLinkValues(link)
  if (!values?.has("code")) return false
  returned = values.toString()
  return true
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)))

async function challengeOf(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))
  return base64url(new Uint8Array(digest))
}

function readPending(): Pending | undefined {
  try {
    const held = JSON.parse(readLocal(PENDING_KEY) ?? "null") as Partial<Pending> | null
    if (
      typeof held?.address === "string" &&
      typeof held.state === "string" &&
      typeof held.secret === "string" &&
      typeof held.at === "number" &&
      Date.now() - held.at < PENDING_MS
    )
      return held as Pending
  } catch {
    // An unreadable record is no record.
  }
  dropPendingSignIn()
  return undefined
}

/** Forgets the sign-in this device was waiting on. */
export function dropPendingSignIn() {
  writeLocal(PENDING_KEY, null)
}

async function answerOf(response: Response): Promise<Record<string, unknown>> {
  const body: unknown = await response.json().catch(() => null)
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {}
}

/** Hermes' API server sends no CORS headers with a 404, so a browser can't tell it from no host. */
async function answersHealth(address: string) {
  const health = await fetch(`${address}/health`, {
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  }).catch(() => null)
  return health?.ok === true
}

async function webappOf(address: string): Promise<string> {
  let response: Response
  try {
    response = await fetch(`${pluginRoot(`${address}/v1`)}/signin/webapp`, {
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    })
  } catch (error) {
    const missing = error instanceof TypeError && (await answersHealth(address))
    throw new SignInError(missing ? "unsupported" : "unreachable")
  }
  if (response.status === 404) throw new SignInError("unsupported")
  if (!response.ok) throw new SignInError("refused")
  const { url, reason } = await answerOf(response)
  if (url === undefined)
    throw new SignInError(REASONS.find((one) => one === reason) ?? "unsupported")
  // It is opened in this tab, so nothing but a web address will do.
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) throw new SignInError("refused")
  return url.replace(/\/+$/, "")
}

/**
 * Asks the host at the typed address where to sign in, keeps the pending sign-in, and answers the
 * Webapp's address and the page on it to open, which returns to `returnTo`.
 */
export async function startHermesSignIn(
  typed: string,
  returnTo: string,
): Promise<{ webapp: string; page: string }> {
  const address = normalizeHostAddress(typed)
  if (!address)
    throw new HostLinkError("Enter a host address like https://host.example.", {
      code: "invalid_address",
    })
  const webapp = await webappOf(address)
  const pending: Pending = { address, state: randomToken(), secret: randomToken(), at: Date.now() }
  const query = new URLSearchParams({
    return_to: returnTo,
    state: pending.state,
    challenge: await challengeOf(pending.secret),
  })
  writeLocal(PENDING_KEY, JSON.stringify(pending))
  return { webapp, page: `${webapp}/login?next=${encodeURIComponent(`${PAGE}?${query}`)}` }
}

/** What the parameters of a return (`code`, `state`, `url`) are to this device. Asks nobody. */
export function readSignInReturn(params: string): SignInReturn {
  const values = new URLSearchParams(params)
  const [code, state, url] = ["code", "state", "url"].map((name) => values.get(name))
  const pending = readPending()
  if (!pending || !code || !url || state !== pending.state) return { kind: "refused" }
  const claim = { address: pending.address, state, code }
  const named = normalizeHostAddress(url) ?? url
  return named === pending.address ? { kind: "ready", claim } : { kind: "ask", claim, named }
}

/** The trade route's refusals the person can act on. */
const TRADE_REFUSALS: Record<string, SignInCode> = {
  code_refused: "start_again",
  too_many_attempts: "too_many_attempts",
  no_key: "no_key",
}

/** Spends the pending sign-in on the claim's code; the host's key, at the address that was typed. */
export async function tradeSignIn(claim: SignInClaim): Promise<{ url: string; key: string }> {
  const pending = readPending()
  if (pending?.state !== claim.state) throw new SignInError("start_again")
  // Gone before the request, so a code is sent once whatever becomes of it.
  dropPendingSignIn()
  const response = await fetch(`${pluginRoot(`${pending.address}/v1`)}/signin/trade`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: claim.code, secret: pending.secret }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  }).catch(() => {
    throw new SignInError("unreachable")
  })
  const { key, error } = await answerOf(response)
  if (!response.ok) {
    const code = (error as { code?: unknown } | undefined)?.code
    throw new SignInError(TRADE_REFUSALS[String(code)] ?? "refused")
  }
  if (typeof key !== "string" || !key) throw new SignInError("refused")
  return { url: pending.address, key }
}
