/**
 * This device's host-inherited account session and its local opt-out.
 *
 * A host that holds a linked account's credential can enroll a linked device as a signed-in device:
 * the plugin returns a short-lived device token (`md_`) and the account profile. The token is kept
 * here, separate from Identity's session, and is used only for the account features the registry
 * allows a device token. A device that signs out sets an opt-out so opening it again does not
 * inherit the still-connected host until it signs in again.
 */
import type { User } from "@netlify/identity"

import { readLocal, writeLocal } from "@/lib/local"

export interface AccountProfile {
  name?: string
  email?: string
  pictureUrl?: string
  provider?: "github" | "google" | string
  accountId?: string
}

export interface DeviceSession {
  token: string
  site: string
  deviceId: string
  accountId: string
  profile: AccountProfile
}

const DEVICE_ID_KEY = "account-device"
const SESSION_KEY = "***"
const OPTOUT_KEY = "account-host-opt-out"

/** This device's stable id for signed-in device counting, made once. */
export function currentDeviceId(): string {
  const held = readLocal(DEVICE_ID_KEY)
  if (held && /^[A-Za-z0-9_-]{1,64}$/.test(held)) return held
  const fresh = crypto.randomUUID()
  writeLocal(DEVICE_ID_KEY, fresh)
  return fresh
}

export function readDeviceSession(): DeviceSession | null {
  try {
    const raw = readLocal(SESSION_KEY)
    const value = raw ? (JSON.parse(raw) as Partial<DeviceSession>) : null
    if (
      !value ||
      typeof value.token !== "string" ||
      !/^md_\S+$/.test(value.token) ||
      typeof value.site !== "string" ||
      typeof value.deviceId !== "string" ||
      typeof value.accountId !== "string" ||
      typeof value.profile !== "object" ||
      value.profile === null
    ) {
      return null
    }
    return value as DeviceSession
  } catch {
    return null
  }
}

export function writeDeviceSession(session: DeviceSession) {
  writeLocal(SESSION_KEY, JSON.stringify(session))
}

export function clearDeviceSession() {
  writeLocal(SESSION_KEY, null)
}

export function hostOptedOut(): boolean {
  return readLocal(OPTOUT_KEY) === "1"
}

export function setHostOptedOut(value: boolean) {
  writeLocal(OPTOUT_KEY, value ? "1" : null)
}

/** The account profile the Account screen draws, shaped like Identity's user. */
export function userFromProfile(profile: AccountProfile, accountId: string): User {
  const name = profile.name?.trim()
  const email = profile.email?.trim()
  const pictureUrl = profile.pictureUrl
  return {
    id: accountId,
    ...(email ? { email } : {}),
    ...(name ? { name } : {}),
    ...(pictureUrl ? { pictureUrl } : {}),
    userMetadata: {
      ...(name ? { full_name: name } : {}),
      ...(pictureUrl ? { avatar_url: pictureUrl } : {}),
    },
    appMetadata: profile.provider ? { provider: profile.provider } : {},
  } as unknown as User
}

/** The provider a signed-in Identity user came through, for the host profile. */
export function providerOfUser(user: User): string | undefined {
  const provider = (user.appMetadata as { provider?: unknown } | undefined)?.provider
  return typeof provider === "string" && provider ? provider : undefined
}
