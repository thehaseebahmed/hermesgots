import {
  getSettings,
  getUser,
  handleAuthCallback,
  logout,
  oauthLogin,
  onAuthChange,
  refreshSession,
  type User,
} from "@netlify/identity"

import {
  nfJwtFromCookie,
  rememberedAccount,
  rememberAccount,
  savedSessionTokens,
  storedUser,
} from "@/lib/identity-session"
import { SITE_URL } from "@/lib/native"
import { isNative } from "@/lib/platform"
import { readDeviceSession } from "@/lib/account-device"
import {
  loadNativeAccount,
  nativeDeviceCall,
  nativeSignIn,
  nativeSignOut,
  nativeSyncCall,
  watchNativeAccount,
} from "@/lib/native-account"

/**
 * GitHub and Google sign-in through Netlify Identity, and a signed-in call to the site's functions.
 * Signing in only proves who owns the documents; it never unlocks them (see `vault.ts`). Which
 * *account* a sign-in belongs to is `netlify/lib/accounts.ts`'s answer: one person, however many
 * providers they signed in with, is one account id.
 */

/** The providers Gots offers, in the order their buttons stand in. */
export type Provider = "github" | "google"
const PROVIDERS: readonly Provider[] = ["github", "google"]

export type Account =
  | { status: "loading" }
  /** No Identity with a provider Gots offers on this deploy (plain `pnpm dev`, or it isn't set up). */
  | { status: "unavailable" }
  /** Signed out, with the providers this deploy has: one button each. */
  | { status: "signed-out"; providers: Provider[] }
  | { status: "signed-in"; user: User; accountId: string; orphanedAt?: number; session?: "device" }

const FUNCTIONS = `${isNative() ? SITE_URL : ""}/.netlify/functions`

/** What the server says about a sign-in's account: its id, and what the address left behind. */
interface Resolved {
  /** The account id every sealed document is keyed by. */
  id: string
  /** When the address settled away from another of this person's sign-ins (ADR 0209). */
  orphanedAt?: number
}

/** The providers the last load found, so a change announced later still knows what to offer. */
let providers: Provider[] = []

export class SyncError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = "SyncError"
    this.status = status
  }
}

/** Signed out, with the providers this deploy has enabled: one button each. */
export function signedOut(): Account {
  return { status: "signed-out", providers }
}

/** The providers this deploy has enabled, in the order their buttons stand in. */
async function enabledProviders(): Promise<Provider[]> {
  try {
    const settings = await getSettings()
    return PROVIDERS.filter((provider) => settings.providers?.[provider])
  } catch {
    return []
  }
}

export async function loadAccount(): Promise<Account> {
  if (isNative()) return loadNativeAccount()
  providers = await enabledProviders()
  if (!providers.length) return { status: "unavailable" }
  restoreSessionCookies()
  try {
    // Finishes a provider's redirect when the URL carries its token; a no-op otherwise.
    await handleAuthCallback()
  } catch {
    // An expired or reused callback leaves the user signed out; the card offers sign-in again.
  }
  return browserAccount()
}

/** The localStorage entry `@netlify/identity` saves the browser session in (gotrue-js's own key). */
const SAVED_SESSION_KEY = "gotrue.user"

/**
 * Puts the auth cookies back from the saved browser session when a returning visit has none:
 * `@netlify/identity` writes both cookies as session cookies, so a closed browser loses them, and
 * its `getUser()` clears the saved session when the `nf_jwt` cookie is missing. The remaining
 * attributes match the library's, with `secure` only on an https page so a local page keeps its
 * session too.
 */
function restoreSessionCookies() {
  if (nfJwtFromCookie(document.cookie)) return
  let raw: string | null = null
  try {
    raw = localStorage.getItem(SAVED_SESSION_KEY)
  } catch {
    return
  }
  const saved = savedSessionTokens(raw)
  if (!saved) return
  const secure = window.location.protocol === "https:" ? "; secure" : ""
  document.cookie = `nf_jwt=${encodeURIComponent(saved.access)}; path=/; samesite=lax${secure}`
  if (saved.refresh)
    document.cookie = `nf_refresh=${encodeURIComponent(saved.refresh)}; path=/; samesite=lax${secure}`
}

/** The access token `@netlify/identity` keeps for the page, in a cookie it makes readable to it: what
 *  this client has to prove a session with when the identity service can't be asked. */
function storedToken() {
  return nfJwtFromCookie(document.cookie)
}

/**
 * The account id every sealed document is keyed by. For a person who has signed in with more than
 * one provider it is the id of the account that holds their documents, not this identity's own
 * (`netlify/lib/accounts.ts`), so it is asked of the server once and remembered per identity: a
 * page opened with no network still knows which account it holds.
 */
async function accountIdOf(identityId: string): Promise<Resolved | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await callFunction("GET", functionUrl("account", { route: "owner" }))
      if (response.status === 200) {
        const body = (await response.json()) as {
          owner?: unknown
          /** When the address settled away from another sign-in of this person's (ADR 0209). */
          orphan?: { at?: unknown }
        }
        const at = body.orphan?.at
        if (typeof body.owner === "string" && body.owner) {
          rememberAccount(identityId, body.owner)
          return { id: body.owner, ...(typeof at === "number" ? { orphanedAt: at } : {}) }
        }
      } else if (response.status === 401) {
        // Signed out: asking again would say the same.
        return null
      }
    } catch {
      // A function that couldn't be asked is no verdict about the account.
    }
    if (attempt === 2) {
      // Nothing answered. The id this device last resolved is what it stands on: a server that
      // can't be asked says nothing about the account, and an address can settle elsewhere (ADR
      // 0207), so the remembered id is a fallback and never a substitute for asking.
      const remembered = rememberedAccount(identityId)
      return remembered ? { id: remembered } : null
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)))
  }
}

/**
 * Forgets what an identity the address settled away from left behind: its sealed documents, its
 * vault among them, and its board row. The key that opens them never reached this side, so this is
 * the only action there is (ADR 0209), and it is asked for behind the app's one confirmation.
 */
export async function forgetOrphans(): Promise<number> {
  const response = await callFunction("POST", functionUrl("account", { route: "forget" }))
  if (!response.ok) throw await failure(response)
  const body = (await response.json()) as { forgotten?: unknown }
  return typeof body.forgotten === "number" ? body.forgotten : 0
}

/**
 * The account: Identity's own answer, or what the stored token still proves. The store is what a
 * failed check falls back to, so a token still in it leaves the session standing instead of showing
 * the gate (docs/adr/0001). An empty store is no account: `@netlify/identity` deletes this cookie
 * itself when it reads a token as unusable, and a cookie that expired or was cleared leaves nothing
 * to stand on either — either way the credentials are gone and the sign-in is real.
 *
 * An account whose id can't be resolved is signed out rather than run under this identity's own:
 * that id writes documents the account owning them could never read.
 */
async function browserAccount(): Promise<Account> {
  let user: User | null = null
  try {
    user = await getUser()
  } catch (error) {
    // Identity couldn't be asked. The stored token still names its owner, so the app runs.
    console.debug("[gots] identity unverified", error)
  }
  user ??= storedUser(storedToken())
  if (!user) return { status: "signed-out", providers }
  const resolved = await accountIdOf(user.id)
  if (!resolved) return { status: "signed-out", providers }
  return {
    status: "signed-in",
    user,
    accountId: resolved.id,
    ...(resolved.orphanedAt ? { orphanedAt: resolved.orphanedAt } : {}),
  }
}

export function watchAccount(callback: (account: Account) => void) {
  if (isNative()) return watchNativeAccount(callback)
  return onAuthChange(async (_event, user) => {
    if (!user) return callback({ status: "signed-out", providers })
    const resolved = await accountIdOf(user.id)
    callback(
      resolved
        ? {
            status: "signed-in",
            user,
            accountId: resolved.id,
            ...(resolved.orphanedAt ? { orphanedAt: resolved.orphanedAt } : {}),
          }
        : { status: "signed-out", providers },
    )
  })
}

/** Signs in with the provider a button stands for. */
export function signIn(provider: Provider) {
  if (isNative()) return nativeSignIn(provider)
  oauthLogin(provider)
}

export async function signOut() {
  if (isNative()) return nativeSignOut()
  await logout()
}

/**
 * A signed-in call to one of the site's functions. `keepalive` is for a write the reader may close
 * the app on: the browser sends it to the end even as the page goes away (a switch flipped and the
 * app swiped off at once). The native app's own call is not the page's, so it has no use for it.
 */
export async function callFunction(
  method: string,
  url: string,
  body?: unknown,
  { keepalive = false }: { keepalive?: boolean } = {},
) {
  // A host-inherited device has no Identity session; its signed-in device token is what the
  // account-feature functions (Community, push devices, sign-out) accept for it.
  const device = readDeviceSession()
  if (device) {
    if (isNative()) return nativeDeviceCall(method, url, body, device.token)
    const headers: Record<string, string> = { Authorization: `Bearer ${device.token}` }
    if (body !== undefined) headers["Content-Type"] = "application/json"
    return fetch(url, {
      method,
      keepalive,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }
  if (isNative()) return nativeSyncCall(method, url, body)
  const send = () =>
    fetch(url, {
      method,
      keepalive,
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  let response = await send()
  if (response.status === 401 && (await refreshSession())) response = await send()
  return response
}

export function functionUrl(name: string, query: Record<string, string>) {
  return `${FUNCTIONS}/${name}?${new URLSearchParams(query)}`
}

export async function failure(response: Response) {
  const body = await response.json().catch(() => null)
  return new SyncError(body?.error ?? `Sync failed (${response.status})`, response.status)
}
