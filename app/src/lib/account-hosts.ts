/**
 * Handing a signed-in account's scoped host credential to linked bots, and taking it back; host-wide
 * sign-in on a linked device; and signed-in device counting.
 *
 * Each linked bot profile's plugin holds its own credential (`plugin/host_account.py`) and the
 * account profile beside it. Signing in reads the credential first, mints or rotates the token
 * through the site's account route, and stores it with the profile through the bot's own plugin
 * route. A linked device inherits the account through `POST /account/device`. Sign-out removes only
 * this device; only the last signed-in device revokes every account host credential and clears
 * linked hosts. A plain Identity app open registers the device without minting host credentials.
 */
import { callFunction, failure, functionUrl, type Account } from "@/lib/account"
import {
  currentDeviceId,
  userFromProfile,
  writeDeviceSession,
  type AccountProfile,
} from "@/lib/account-device"
import { currentAccount } from "@/lib/account-state"
import { db, type Profile } from "@/lib/db"
import { siteUrl } from "@/lib/native"
import { PluginRefused, forgetPluginInfo, pluginCall, type HostConnection } from "@/lib/plugin-info"

/** What a bot's plugin answers at `/account`: whether this profile holds a credential, and its id. */
export interface PluginAccount {
  linked?: boolean
  hostId?: string
  site?: string
  token?: string
  deviceId?: string
  accountId?: string
  profile?: AccountProfile
}

/** The account profile a linked host stores beside its credential. */
function hostProfile(): AccountProfile | undefined {
  const account = currentAccount()
  if (account.status !== "signed-in") return undefined
  const { user } = account
  const profile: AccountProfile = { accountId: account.accountId }
  if (user.name) profile.name = user.name
  if (user.email) profile.email = user.email
  if (user.pictureUrl) profile.pictureUrl = user.pictureUrl
  const provider = (user.appMetadata as { provider?: unknown } | undefined)?.provider
  if (typeof provider === "string" && provider) profile.provider = provider
  return profile
}

/** This device's linked bot profiles: a profile row with a host address and key. */
export async function linkedBotProfiles(): Promise<Profile[]> {
  const profiles = await db.profiles.toArray()
  return profiles.filter((profile) => profile.baseUrl.trim() && profile.apiKey.trim())
}

/** The connection a bot profile's plugin is reached through. */
export function hostOf(profile: Profile): HostConnection {
  return { baseUrl: profile.baseUrl, apiKey: profile.apiKey }
}

/** Mints a new host credential, or rotates the token of one this profile already owns. */
async function mintHostCredential(hostId?: string): Promise<{ hostId: string; token: string }> {
  const response = await callFunction(
    "POST",
    functionUrl("registry", { route: "host" }),
    hostId ? { hostId } : {},
  )
  // A rotation whose host record the account no longer holds mints a fresh one instead.
  if (hostId && response.status === 404) return mintHostCredential()
  if (!response.ok) throw await failure(response)
  const body = (await response.json()) as { hostId?: unknown; token?: unknown }
  if (typeof body.hostId !== "string" || !body.hostId || typeof body.token !== "string" || !body.token) {
    throw new Error("The site's host credential answer couldn't be read.")
  }
  return { hostId: body.hostId, token: body.token }
}

/**
 * Gives one linked bot profile a host credential. A plugin from before the account route answers
 * 404 and is left alone: there is nothing on it that knows how to hold one.
 */
export async function giveHostCredential(host: HostConnection): Promise<void> {
  // A device that inherited sign-in through a host has no Identity session to mint with; the
  // host already holds the credential the account gave it.
  const account = currentAccount()
  if (account.status === "signed-in" && account.session === "device") return
  let read: PluginAccount
  try {
    read = await pluginCall<PluginAccount>(host, "/account")
  } catch (error) {
    if (error instanceof PluginRefused && error.status === 404) return
    throw error
  }
  const held = read.linked && typeof read.hostId === "string" && read.hostId ? read.hostId : undefined
  const { hostId, token } = await mintHostCredential(held)
  const profile = hostProfile()
  await pluginCall(host, "/account", {
    body: { site: siteUrl(), hostId, token, ...(profile ? { profile } : {}) },
    signal: AbortSignal.timeout(15_000),
  })
  // The host's advertised features now include registry_push: forget a cached answer from before.
  forgetPluginInfo()
}

/** Deletes one linked bot profile's stored credential. An older plugin has none to delete. */
export async function clearHostCredential(host: HostConnection): Promise<void> {
  try {
    await pluginCall(host, "/account", { method: "DELETE", signal: AbortSignal.timeout(15_000) })
    forgetPluginInfo()
  } catch (error) {
    if (error instanceof PluginRefused && error.status === 404) return
    throw error
  }
}

/** Gives every linked bot profile its own host credential; one failure does not stop another. */
export async function giveLinkedHostCredentials(): Promise<void> {
  const profiles = await linkedBotProfiles()
  await Promise.all(
    profiles.map((profile) =>
      giveHostCredential(hostOf(profile)).catch((error: unknown) => {
        console.debug("[gots] host credential handoff failed", error)
      }),
    ),
  )
}

/** Deletes every linked bot profile's stored credential, best effort. */
export async function clearLinkedHostCredentials(): Promise<void> {
  const profiles = await linkedBotProfiles()
  await Promise.allSettled(profiles.map((profile) => clearHostCredential(hostOf(profile))))
}

/**
 * Revokes every host credential of the account, then clears each linked bot profile's stored
 * credential. A refused answer throws so the Account page shows the site's refusal.
 */
export async function revokeAccountHosts(): Promise<{ revoked: number }> {
  const response = await callFunction(
    "POST",
    functionUrl("registry", { route: "hosts/revoke" }),
    {},
  )
  if (!response.ok) throw await failure(response)
  const body = (await response.json().catch(() => null)) as { revoked?: unknown } | null
  await clearLinkedHostCredentials()
  return { revoked: typeof body?.revoked === "number" ? body.revoked : 0 }
}

let registering: Promise<void> | undefined

/**
 * Enrols this Identity-signed-in device with the registry so the signed-in device count includes
 * it. It mints no host credential, so a plain open still cannot undo another device's sign-out.
 * Concurrent reads share one enrollment.
 */
export function registerIdentityDevice(): Promise<void> {
  registering ??= registerIdentityDeviceNow().finally(() => {
    registering = undefined
  })
  return registering
}

async function registerIdentityDeviceNow(): Promise<void> {
  const account = currentAccount()
  if (account.status !== "signed-in" || account.session === "device") return
  const response = await callFunction(
    "POST",
    functionUrl("registry", { route: "signed-in-devices" }),
    { deviceId: currentDeviceId() },
  )
  if (!response.ok) throw await failure(response)
}

let inheriting: Promise<Account | null> | undefined

/**
 * Inherits a linked host's account connection: asks the plugin to enrol this device and returns
 * the signed-in device token and profile. Null means no linked host holds an account, or none of
 * them could be asked. Concurrent reads at app entry share one enrollment, so a token is not
 * rotated under itself.
 */
export function inheritHostAccount(): Promise<Account | null> {
  inheriting ??= inheritHostAccountNow().finally(() => {
    inheriting = undefined
  })
  return inheriting
}

async function inheritHostAccountNow(): Promise<Account | null> {
  for (const profile of await linkedBotProfiles()) {
    let answer: PluginAccount
    try {
      answer = await pluginCall<PluginAccount>(hostOf(profile), "/account/device", {
        body: { deviceId: currentDeviceId() },
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      continue
    }
    if (
      answer?.linked !== true ||
      typeof answer.token !== "string" ||
      !/^md_\S+$/.test(answer.token) ||
      typeof answer.site !== "string" ||
      !answer.site ||
      typeof answer.accountId !== "string" ||
      !answer.accountId
    ) {
      continue
    }
    const raw = (answer.profile ?? {}) as Record<string, unknown>
    const clean: AccountProfile = { accountId: answer.accountId }
    if (typeof raw.name === "string" && raw.name) clean.name = raw.name
    if (typeof raw.email === "string" && raw.email) clean.email = raw.email
    if (typeof raw.pictureUrl === "string" && raw.pictureUrl) clean.pictureUrl = raw.pictureUrl
    if (raw.provider === "github" || raw.provider === "google") clean.provider = raw.provider
    writeDeviceSession({
      token: answer.token,
      site: answer.site,
      deviceId: typeof answer.deviceId === "string" && answer.deviceId ? answer.deviceId : currentDeviceId(),
      accountId: answer.accountId,
      profile: clean,
    })
    return {
      status: "signed-in",
      session: "device",
      user: userFromProfile(clean, answer.accountId),
      accountId: answer.accountId,
    }
  }
  return null
}

/**
 * Signs this device out on the site: removes its signed-in device and push record and leaves any
 * other signed-in devices counting. Only the last device's sign-out revokes the account's hosts.
 * A refused answer throws so the UI leaves the account signed in.
 */
export async function signOutSignedInDevice(
  pushDevice?: string,
): Promise<{ remaining: number; disconnected: boolean }> {
  const response = await callFunction(
    "POST",
    functionUrl("registry", { route: "signed-in-device/signout" }),
    { deviceId: currentDeviceId(), ...(pushDevice ? { pushDevice } : {}) },
  )
  if (!response.ok) throw await failure(response)
  const body = (await response.json().catch(() => null)) as {
    remaining?: unknown
    disconnected?: unknown
  } | null
  return {
    remaining: typeof body?.remaining === "number" ? body.remaining : 0,
    disconnected: body?.disconnected === true,
  }
}
