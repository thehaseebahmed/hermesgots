/**
 * The plugin's push routes (`plugin/push.py`, `plugin/device_keys.py`, `plugin/ntfy.py`), as the
 * app calls them: one device's subscription, a bot's mute, a dismissal, the tray's notice key and a
 * bot's ntfy target. Every call goes over the bot's own key.
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import type { Face } from "@/lib/face"
import { siteUrl } from "@/lib/native"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import type { NtfyState } from "@/lib/push-transport"

/** What a device gives the plugin to push to it: its browser subscription and the VAPID key made for it. */
export interface PushRegistration {
  device: string
  subscription: PushSubscriptionJSON
  vapid_key: string
  subject: string
  /** The categories of push this device wants (see `push-kinds.ts`). */
  categories: string[]
}

/** Where a bot publishes its news over ntfy, as the app writes it (`plugin/ntfy.py`). */
export interface NtfyRegistration {
  /** Each value is written only where named: a target is edited a field at a time. */
  server?: string
  topic?: string
  /** Left out where the host already holds one for this server and topic: it is never read back. */
  token?: string
  /** This device, so no other transport tells it the same news; left out to write the target alone. */
  device?: string
  categories?: string[]
  /** Each category's importance, which ntfy carries as the message's priority. */
  priorities?: Record<string, number>
}

const write = (host: HostConnection, path: string, body: unknown) =>
  pluginCall(host, path, { body, signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) }).then(() => {})

export function registerPush(host: HostConnection, registration: PushRegistration) {
  return write(host, "/push", registration)
}

export function unregisterPush(host: HostConnection, endpoint: string) {
  return write(host, "/push/remove", { endpoint })
}

/**
 * Mutes the bot's pushes, clears an earlier version's character, and names this app's site and the
 * bot's coin face so notifications wear that face.
 */
export function setPushMuted(host: HostConnection, muted: boolean, face: Face) {
  const site = siteUrl()
  return write(host, "/push/mute", { muted, bot: null, ...(site ? { site } : {}), face })
}

/**
 * Tells a bot's plugin a subject is no news on any device (ADR 0169). `device` is this device's own
 * id, so it is not told what it already closed.
 */
export function dismissPush(host: HostConnection, sessionId: string, device?: string) {
  return write(host, "/push/dismiss", { session_id: sessionId, ...(device ? { device } : {}) })
}

/** Hands this phone's notice key to a bot's plugin (ADR 0168), over the bot's own key. */
export function registerNoticeKey(host: HostConnection, device: string, key: string) {
  return write(host, "/push/key", { device, key })
}

/** Tells a bot's plugin to forget this phone's key: its presses are refused from then on. */
export function unregisterNoticeKey(host: HostConnection, device: string) {
  return write(host, "/push/key/remove", { device })
}

/** Where a bot's host publishes, and whether this phone is one it publishes to. */
export function getNtfy(host: HostConnection, device?: string) {
  const query = device ? `?device=${encodeURIComponent(device)}` : ""
  return pluginCall<NtfyState>(host, `/push/ntfy${query}`)
}

/** Hands a bot's plugin its ntfy target. A plugin without the route refuses with a 404. */
export function registerNtfy(host: HostConnection, registration: NtfyRegistration) {
  return pluginCall<NtfyState>(host, "/push/ntfy", {
    body: registration,
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/** This device stops getting a bot's news over ntfy; with no device named, the target is cleared. */
export function unregisterNtfy(host: HostConnection, device?: string) {
  return write(host, "/push/ntfy/remove", { device })
}
