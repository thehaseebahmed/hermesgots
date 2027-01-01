/**
 * Linking a host with its Hermes sign-in (ADR 0364, ADR 0365): ask the host where to sign in, keep
 * one pending sign-in on this device, and trade the code that comes back for the host's key.
 *
 * `scripts/test-hermes-sign-in.mjs` runs it under `node --experimental-strip-types`, so every
 * runtime import names its `.ts` file and leads to nothing that cannot run there.
 */
import { toBase64Url } from "./base64url.ts"
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "./freshness.ts"
import { normalizeWebAddress, pluginRoot } from "./host-url.ts"
import {
  hostLinkValues,
  invalidAddressError,
  normalizeHostAddress,
  reachedAddress,
} from "./link-host.ts"
import { readLocal, writeLocal } from "./local.ts"
import { HOST_UNREACHABLE } from "./words.ts"

/** Where a sign-in comes back to in the Android and desktop apps (`link.DEEP_LINK` in the plugin). */
export const LINK_RETURN_URL = "gots://link"

/** The web app's screen a sign-in comes back to (`signin.RETURN_PATH` in the plugin). */
export const LINK_RETURN_PATH = "/link/return"

/** What the person reads for each way a sign-in can't go on. A host's own text is never shown. */
export const SIGN_IN_WORDS = {
  hermes_too_old: "Signing in needs Hermes 1.0 or newer. Use the QR code or API key.",
  no_sign_in: "This host has no Hermes sign-in. Run `hermes gots link` on it.",
  webapp_off: "Hermes' web interface is off or private. Run `hermes gots link` on the host.",
  webapp_unreachable: "Couldn’t open the sign-in page. Check your connection and try again.",
  unsupported: "This host cannot sign in with Hermes. Use the QR code or API key.",
  unreachable: HOST_UNREACHABLE,
  no_browser: "Couldn’t open the browser. Try again.",
  refused: "The host couldn’t sign you in. Try again.",
  not_kept: "This device couldn’t keep the sign-in. Use the QR code or API key.",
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
let linking = false

/** Whether a sign-in of this device's is on its way to a link, or asking where to send its code. */
const underWay = () => linking || readSignInReturn(returned).kind !== "refused"

/** A stranger's return never takes the place of one of this device's. */
function holdReturn(params: string) {
  if (readSignInReturn(params).kind === "refused" && underWay()) return
  returned = params
}

/** The trade spends the pending sign-in, so only this says one is still on its way. */
export function noteLinking(work: Promise<unknown>) {
  linking = true
  const done = () => {
    linking = false
  }
  void work.then(done, done)
}

/** Takes a return's fragment off the address bar, before anything can read or send it. */
export function takeSignInReturn(): string {
  if (location.pathname === LINK_RETURN_PATH && location.hash) {
    const fragment = location.hash.slice(1)
    history.replaceState(history.state, "", location.pathname)
    holdReturn(fragment)
  }
  return returned
}

/** Takes a sign-in's return out of a `gots://link` address, so no route has to carry its code. */
export function receiveSignInReturn(link: string): boolean {
  const values = hostLinkValues(link)
  if (!values?.has("code")) return false
  holdReturn(values.toString())
  return true
}

const randomToken = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)))

async function challengeOf(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))
  return toBase64Url(new Uint8Array(digest))
}

const forgetPending = () => writeLocal(PENDING_KEY, null)

function readPending(): Pending | undefined {
  try {
    const held = JSON.parse(readLocal(PENDING_KEY) ?? "null") as Partial<Pending> | null
    if (
      typeof held?.address === "string" &&
      typeof held.state === "string" &&
      typeof held.secret === "string" &&
      typeof held.at === "number"
    ) {
      const age = Date.now() - held.at
      if (age >= 0 && age < PENDING_MS) return held as Pending
    }
  } catch {
    // An unreadable record is no record.
  }
  forgetPending()
  return undefined
}

/** Gives up the sign-in a claim came from, and no other started since. */
export function cancelSignIn(claim: SignInClaim) {
  if (readPending()?.state === claim.state) forgetPending()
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
  // It is opened in this tab, so only an address this app would call.
  const webapp = typeof url === "string" ? normalizeWebAddress(url) : undefined
  if (!webapp) throw new SignInError("refused")
  // The host probes its own Webapp on the address it binds, which this device may not reach.
  if (!(await loginAnswers(webapp))) throw new SignInError("webapp_unreachable")
  return webapp
}

/** Whether the sign-in page answers from this device, whatever it says: no-cors reads none of it. */
async function loginAnswers(webapp: string) {
  try {
    await fetch(`${webapp}/login`, {
      mode: "no-cors",
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    })
    return true
  } catch {
    return false
  }
}

/**
 * Asks the host at the typed address where to sign in, keeps the pending sign-in, and answers the
 * page on its Webapp to open, which returns to `returnTo`. `linked` are this device's hosts.
 */
export async function startHermesSignIn(
  typed: string,
  returnTo: string,
  linked: string[] = [],
): Promise<string> {
  const address = await reachedAddress(typed, { app: returnTo === LINK_RETURN_URL, linked })
  if (!address) throw invalidAddressError()
  const webapp = await webappOf(address)
  const pending: Pending = { address, state: randomToken(), secret: randomToken(), at: Date.now() }
  const query = new URLSearchParams({
    return_to: returnTo,
    state: pending.state,
    challenge: await challengeOf(pending.secret),
    host: address,
  })
  const record = JSON.stringify(pending)
  writeLocal(PENDING_KEY, record)
  // A sign-in that isn't kept can't finish, and its return would only ask to start another.
  if (readLocal(PENDING_KEY) !== record) throw new SignInError("not_kept")
  return `${webapp}/login?next=${encodeURIComponent(`${PAGE}?${query}`)}`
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
  forgetPending()
  const response = await fetch(`${pluginRoot(`${pending.address}/v1`)}/signin/trade`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: claim.code, secret: pending.secret }),
    // The secret goes to the typed address and nowhere it points.
    redirect: "error",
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
