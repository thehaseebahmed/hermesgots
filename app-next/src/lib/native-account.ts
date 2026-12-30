import { Browser } from "@capacitor/browser"
import { CapacitorHttp } from "@capacitor/core"
import type { User } from "@netlify/identity"

import type { Account, Provider } from "@/lib/account"
import {
  rememberedAccount,
  rememberAccount,
  storedUser,
  tradeOutcome,
  type Tokens,
} from "@/lib/identity-session"
import { readLocal, writeLocal } from "@/lib/local"
import { onAppLink, SITE_URL } from "@/lib/native"

/**
 * Identity for the Android app. `@netlify/identity` only talks to the page's own origin, which is
 * `https://localhost` here, so this calls the deploy's Identity API directly. Requests go through
 * native HTTP so CORS doesn't apply. GitHub's and Google's sign-ins run in a Custom Tab on
 * `public/auth/native.html`, which hands the tokens back through `gots://auth`.
 *
 * Identity revokes a refresh token as it spends it, and more than one call site can reach a refresh
 * in the same tick, so this trades one at a time and re-reads the store before believing a
 * rejection: only the service's own word about the stored token ends the session (docs/adr/0001).
 */

const IDENTITY = `${SITE_URL}/.netlify/identity`
const STORAGE_KEY = "identity"
const PROVIDERS: readonly Provider[] = ["github", "google"]

/** The providers this deploy has enabled, so a change announced later still knows what to offer. */
let providers: Provider[] = []

const listeners = new Set<(account: Account) => void>()
let listening = false

function readTokens(): Tokens | null {
  try {
    const raw = readLocal(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Tokens) : null
  } catch {
    return null
  }
}

function writeTokens(tokens: Tokens | null) {
  writeLocal(STORAGE_KEY, tokens && JSON.stringify(tokens))
}

function parse(data: unknown) {
  if (typeof data !== "string") return data
  try {
    return JSON.parse(data)
  } catch {
    return data
  }
}

async function http(
  method: string,
  url: string,
  options: { token?: string; json?: unknown; form?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = {}
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  if (options.json !== undefined) headers["Content-Type"] = "application/json"
  if (options.form) headers["Content-Type"] = "application/x-www-form-urlencoded"
  const response = await CapacitorHttp.request({
    method,
    url,
    headers,
    data: options.form ?? options.json,
  })
  return { status: response.status, data: parse(response.data) }
}

function toUser(data: Record<string, unknown>): User {
  const meta = (data.user_metadata ?? {}) as Record<string, unknown>
  const name = meta.full_name ?? meta.name
  return {
    id: String(data.id),
    email: typeof data.email === "string" ? data.email : undefined,
    name: typeof name === "string" ? name : undefined,
    pictureUrl: typeof meta.avatar_url === "string" ? meta.avatar_url : undefined,
    userMetadata: meta,
    appMetadata: (data.app_metadata ?? {}) as Record<string, unknown>,
  }
}

function tokensFrom(params: URLSearchParams | Record<string, unknown>): Tokens | null {
  const get = (key: string) =>
    params instanceof URLSearchParams ? params.get(key) : (params[key] as string | undefined)
  const access = get("access_token")
  const refresh = get("refresh_token")
  if (!access || !refresh) return null
  const expiresIn = Number(get("expires_in"))
  return {
    access,
    refresh,
    expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
  }
}

/** A trade already in flight. Identity revokes a refresh token as it spends it, so a second caller
 *  replaying the same one would be answered with a rejected token and read that as a sign-out. */
let inFlight: Promise<Tokens | null> | undefined

/** A token's first characters: enough to tell two trades apart in the console, no use to anyone. */
function tag(token: string | null | undefined) {
  return token ? token.slice(0, 6) : null
}

async function exchange(tokens: Tokens): Promise<Tokens | null> {
  const response = await http("POST", `${IDENTITY}/token`, {
    form: { grant_type: "refresh_token", refresh_token: tokens.refresh },
  })
  const stored = readTokens()
  const outcome = tradeOutcome(response.status, tokens.refresh, stored?.refresh ?? null)
  console.debug("[gots] identity refresh", {
    outcome,
    status: response.status,
    spent: tag(tokens.refresh),
    stored: tag(stored?.refresh),
  })
  if (outcome === "renewed") {
    const next = tokensFrom(response.data as Record<string, unknown>)
    if (!next) throw new Error("Sign-in refresh gave no tokens")
    writeTokens(next)
    return next
  }
  if (outcome === "swapped") return stored
  if (outcome === "retry") throw new Error(`Sign-in refresh failed (${response.status})`)
  writeTokens(null)
  notify({ status: "signed-out", providers })
  return null
}

function refresh(tokens: Tokens) {
  inFlight ??= exchange(tokens).finally(() => {
    inFlight = undefined
  })
  return inFlight
}

/** A current access token, refreshed when it is about to expire (or `force`d after a 401). */
export async function accessToken(force = false) {
  const tokens = readTokens()
  if (!tokens) return null
  if (!force && tokens.expiresAt - Date.now() > 60_000) return tokens.access
  return (await refresh(tokens))?.access ?? null
}

async function currentUser() {
  let token = await accessToken()
  if (!token) return null
  let response = await http("GET", `${IDENTITY}/user`, { token })
  if (response.status === 401) {
    token = await accessToken(true)
    if (!token) return null
    response = await http("GET", `${IDENTITY}/user`, { token })
  }
  if (response.status === 401) {
    writeTokens(null)
    return null
  }
  if (response.status !== 200) throw new Error(`Couldn't load the account (${response.status})`)
  return toUser(response.data as Record<string, unknown>)
}

/** The account's user: Identity's own answer when it can be asked, and the stored token's owner when
 *  it can't, so a check that fails leaves the session standing on what the store still holds
 *  (docs/adr/0001). */
async function identityUser(): Promise<User | null> {
  try {
    return await currentUser()
  } catch (error) {
    console.debug("[gots] identity unverified", error)
    return storedUser(readTokens()?.access ?? null)
  }
}

function notify(account: Account) {
  listeners.forEach((listener) => listener(account))
}

/**
 * The account id every sealed document is keyed by: for someone who has signed in with more than
 * one provider, the id of the account that holds their documents rather than this identity's own
 * (`netlify/lib/accounts.ts`). It is asked on every load, since which identity holds an address can
 * settle on another, and the id this device last resolved is only the fallback for a function that
 * can't be asked.
 */
async function accountIdOf(user: User): Promise<{ id: string; orphanedAt?: number } | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const token = await accessToken()
      const response = await http("GET", `${SITE_URL}/.netlify/functions/account?route=owner`, {
        token: token ?? undefined,
      })
      const body = response.data as {
        owner?: unknown
        orphan?: { at?: unknown }
      } | null
      const owner = body?.owner
      const at = body?.orphan?.at
      if (response.status === 200 && typeof owner === "string" && owner) {
        rememberAccount(user.id, owner)
        return { id: owner, ...(typeof at === "number" ? { orphanedAt: at } : {}) }
      }
      // Signed out: asking again would say the same.
      if (response.status === 401) return null
    } catch {
      // A function that couldn't be asked is no verdict about the account.
    }
    if (attempt === 2) {
      // Nothing answered: the id this device last resolved is what it stands on. The address can
      // settle on another identity (ADR 0207), so the remembered id is a fallback, never a
      // substitute for asking.
      const remembered = rememberedAccount(user.id)
      return remembered ? { id: remembered } : null
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)))
  }
}

/** The account a sign-in is for, announced to every listener. */
async function announce(user: User | null) {
  const resolved = user ? await accountIdOf(user) : null
  notify(
    user && resolved
      ? {
          status: "signed-in",
          user,
          accountId: resolved.id,
          ...(resolved.orphanedAt ? { orphanedAt: resolved.orphanedAt } : {}),
        }
      : { status: "signed-out", providers },
  )
}

/**
 * Takes a `gots://auth` return: the tokens the sign-in handed back, and the account they are for.
 * Answers whether the link was this handler's, so no other module acts on it.
 */
function onAppUrl(url: string): boolean {
  if (!url.startsWith("gots://auth")) return false
  const tokens = tokensFrom(new URLSearchParams(url.split("#")[1] ?? ""))
  void Browser.close().catch(() => {})
  if (tokens) {
    writeTokens(tokens)
    void identityUser().then(announce)
  }
  return true
}

function listen() {
  if (listening) return
  listening = true
  onAppLink(onAppUrl)
}

export async function loadNativeAccount(): Promise<Account> {
  if (!SITE_URL) return { status: "unavailable" }
  listen()
  try {
    const settings = await http("GET", `${IDENTITY}/settings`)
    const external = (settings.data as { external?: Record<string, boolean> } | null)?.external
    if (settings.status !== 200) return { status: "unavailable" }
    providers = PROVIDERS.filter((provider) => external?.[provider])
  } catch {
    return { status: "unavailable" }
  }
  if (!providers.length) return { status: "unavailable" }
  const user = await identityUser()
  if (!user) return { status: "signed-out", providers }
  const resolved = await accountIdOf(user)
  return resolved
    ? {
        status: "signed-in",
        user,
        accountId: resolved.id,
        ...(resolved.orphanedAt ? { orphanedAt: resolved.orphanedAt } : {}),
      }
    : { status: "signed-out", providers }
}

export function watchNativeAccount(callback: (account: Account) => void) {
  listen()
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

/** Opens the deploy's sign-in page for one provider in a Custom Tab, which returns `gots://auth`. */
export function nativeSignIn(provider: Provider) {
  void Browser.open({ url: `${SITE_URL}/auth/native.html?provider=${provider}` })
}

export async function nativeSignOut() {
  const tokens = readTokens()
  writeTokens(null)
  notify({ status: "signed-out", providers })
  if (tokens) await http("POST", `${IDENTITY}/logout`, { token: tokens.access }).catch(() => {})
}

/** Calls the sync function with a Bearer token, shaped as a `Response` for `account.ts`. */
export async function nativeSyncCall(method: string, url: string, body?: unknown) {
  const send = async (token: string | null) => {
    const response = await http(method, url, { token: token ?? undefined, json: body })
    const empty = response.status === 204 || response.data === "" || response.data == null
    return new Response(empty ? null : JSON.stringify(response.data), {
      status: response.status,
      headers: { "Content-Type": "application/json" },
    })
  }
  let response = await send(await accessToken())
  if (response.status === 401) {
    const token = await accessToken(true)
    if (token) response = await send(token)
  }
  return response
}

/** Calls an account-feature function with a host-inherited device's token, no Identity session. */
export async function nativeDeviceCall(method: string, url: string, body: unknown, token: string) {
  const response = await http(method, url, { token, json: body })
  const empty = response.status === 204 || response.data === "" || response.data == null
  return new Response(empty ? null : JSON.stringify(response.data), {
    status: response.status,
    headers: { "Content-Type": "application/json" },
  })
}
