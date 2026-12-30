/**
 * Whether a host may be asked at all, in one place (ADR 0291): the device's own network as the
 * browser reports it, and each host's last answer. A screen, a poll and a health probe ask the same
 * question here, so a device with no network renders at once instead of waiting out a read's
 * timeout on every row of a page, and a host that stopped answering is told apart from a device that
 * cannot reach anything — the two the app words differently.
 *
 * Import-free, so the requests and the unit tests that drive them load it directly; the hook a
 * screen reads it through is `use-reach.ts`.
 */

/** What a read would find, the device's own network deciding before any host's. */
export type Reach = "online" | "device-offline" | "host-offline"

/**
 * The reach two facts make. The device comes first: with no network at all no host can be reached,
 * so naming one as the one that isn't answering would be a guess about a question nobody asked.
 */
export function reachFrom(deviceOnline: boolean, hostAway: boolean): Reach {
  if (!deviceOnline) return "device-offline"
  return hostAway ? "host-offline" : "online"
}

/** Whether a read is asked at all: a read that cannot be sent is not waited on. */
export const mayAsk = (reach: Reach) => reach === "online"

/** The words a refusal that was never sent carries, in the app's voice. */
export const NO_NETWORK = "You’re offline."

/** A request not made: this device has no network, so it is not worth a timeout to learn it. */
export class NoNetwork extends Error {
  constructor() {
    super(NO_NETWORK)
    this.name = "NoNetwork"
  }
}

/** A host is told apart by its address, which is what a read is sent to. */
export const hostKey = (host: { baseUrl: string }) => host.baseUrl

let deviceOnline = typeof navigator === "undefined" || navigator.onLine !== false
const away = new Map<string, number>()
let listeners = new Set<() => void>()
let reconnected = new Set<() => void>()

function tell() {
  for (const listener of [...listeners]) listener()
}

/**
 * This device's own network, as the browser told it. Coming back clears every host's away mark: the
 * reason nothing answered is gone, so the reads that were held are worth asking again.
 */
export function noteDevice(online: boolean) {
  if (online === deviceOnline) return
  deviceOnline = online
  if (online) away.clear()
  tell()
  if (online) for (const listener of [...reconnected]) listener()
}

/** The device's own network: false only where the browser says there is none. */
export const deviceIsOnline = () => deviceOnline

/** Whether this device has no network at all. */
export const deviceHasNoNetwork = () => !deviceOnline

/** A read of this host could not be sent, or was sent and nothing answered. Every failure moves the
 *  moment, so the hold a failure starts is counted from the last one rather than from the first. */
export function noteAway(host: { baseUrl: string }) {
  const key = hostKey(host)
  const was = away.has(key)
  away.set(key, Date.now())
  if (!was) tell()
}

/** This host answered, whatever it said, so it is not away. */
export function noteAnswer(host: { baseUrl: string }) {
  if (!away.delete(hostKey(host))) return
  tell()
}

/** How long a host that did not answer is stood off before a read is tried again: long enough that
 *  a page of rows does not each wait out its own timeout, short enough that a host which came back
 *  is not stood off for the life of the page. */
export const AWAY_HOLD_MS = 30_000

/** Whether a host's last failure still stands off the next read of it. The state itself stands
 *  until the host answers — this is only about trying again. */
export const awayHolds = (since: number | undefined, now: number) =>
  since !== undefined && now - since < AWAY_HOLD_MS

/** What a read of this host would find now. */
export const reachFor = (host: { baseUrl: string }) =>
  reachFrom(deviceOnline, away.has(hostKey(host)))

/** When a host last stopped answering, for a screen that says how long it has been. */
export const awaySince = (host: { baseUrl: string }) => away.get(hostKey(host))

/** Hears of every change to the reach, and of nothing else. */
export function subscribeReach(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Hears the device's network come back, which is when held reads are asked again. */
export function onReconnect(listener: () => void) {
  reconnected.add(listener)
  return () => {
    reconnected.delete(listener)
  }
}

/**
 * Listens to the browser's own online and offline news, which is the only thing that turns a
 * device's reach; the app calls this once as it starts.
 */
export function watchDevice(): () => void {
  if (typeof window === "undefined") return () => {}
  deviceOnline = navigator.onLine !== false
  const on = () => noteDevice(true)
  const off = () => noteDevice(false)
  window.addEventListener("online", on)
  window.addEventListener("offline", off)
  return () => {
    window.removeEventListener("online", on)
    window.removeEventListener("offline", off)
  }
}

/** Everything this layer holds, for a test that would otherwise run beside what an earlier one left. */
export function forgetReach() {
  away.clear()
  listeners = new Set()
  reconnected = new Set()
  deviceOnline = true
}
