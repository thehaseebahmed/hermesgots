/**
 * Web Push from this host, with Node's own crypto: a message encrypted to one browser subscription
 * (`aes128gcm`, RFC 8291) and signed with the VAPID key the app made for that device (RFC 8292).
 * The same two steps as `plugin/push.py`, so the app's service worker (`public/push-sw.js`) reads a
 * CLI host's message exactly as it reads a Hermes host's.
 */
import {
  createCipheriv,
  createECDH,
  createHash,
  createPrivateKey,
  hkdfSync,
  randomBytes,
  sign,
} from "node:crypto"
import { lookup as dnsLookup } from "node:dns/promises"
import net from "node:net"

/** A message waits this long at the push service for an offline device. */
export const TTL_SECONDS = 600
export const SEND_TIMEOUT_MS = 10_000
const RECORD_SIZE = 4096

export interface WebSubscription {
  endpoint: string
  device: string
  p256dh: string
  auth: string
  vapid_key: string
  subject: string
  created_at: number
  categories?: string[]
}

export function b64url(data: Buffer): string {
  return data.toString("base64url")
}

export function unb64url(text: string): Buffer {
  return Buffer.from(text, "base64url")
}

function hkdf(ikm: Buffer, salt: Buffer, info: Buffer, length: number): Buffer {
  return Buffer.from(hkdfSync("sha256", ikm, salt, info, length))
}

/** `aes128gcm` (RFC 8291): the request body for a message to one subscription. */
export function encrypt(payload: Buffer, p256dh: string, auth: string): Buffer {
  const uaPublic = unb64url(p256dh)
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("Not a P-256 public key")
  const authSecret = unb64url(auth)
  if (authSecret.length === 0) throw new Error("Missing auth secret")
  const sender = createECDH("prime256v1")
  const senderPublic = sender.generateKeys()
  const secret = sender.computeSecret(uaPublic)
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, senderPublic])
  const ikm = hkdf(secret, authSecret, keyInfo, 32)
  const salt = randomBytes(16)
  const key = hkdf(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16)
  const nonce = hkdf(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12)
  const cipher = createCipheriv("aes-128-gcm", key, nonce)
  // A single record, so the padding delimiter is the last-record marker.
  const sealed = Buffer.concat([
    cipher.update(Buffer.concat([payload, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ])
  const size = Buffer.alloc(4)
  size.writeUInt32BE(RECORD_SIZE)
  const header = Buffer.concat([salt, size, Buffer.from([senderPublic.length]), senderPublic])
  return Buffer.concat([header, sealed])
}

/** The VAPID key the app made, as a signing key and its public point. */
function vapidKey(vapidKeyB64: string): {
  key: ReturnType<typeof createPrivateKey>
  point: Buffer
} {
  const d = unb64url(vapidKeyB64)
  if (d.length === 0 || d.length > 32) throw new Error("Not a P-256 private key")
  const padded = Buffer.concat([Buffer.alloc(32 - d.length), d])
  const ecdh = createECDH("prime256v1")
  ecdh.setPrivateKey(padded)
  const point = ecdh.getPublicKey()
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: b64url(padded),
      x: b64url(point.subarray(1, 33)),
      y: b64url(point.subarray(33, 65)),
    },
    format: "jwk",
  })
  return { key, point }
}

/** The `Authorization` header of RFC 8292: a short-lived ES256 token for the push service. */
export function vapidHeaders(
  endpoint: string,
  vapidKeyB64: string,
  subject: string,
  nowMs = Date.now(),
): Record<string, string> {
  const { origin } = new URL(endpoint)
  const { key, point } = vapidKey(vapidKeyB64)
  const segment = (value: unknown) => b64url(Buffer.from(JSON.stringify(value)))
  const signing = `${segment({ typ: "JWT", alg: "ES256" })}.${segment({
    aud: origin,
    exp: Math.floor(nowMs / 1000) + 12 * 3600,
    sub: subject,
  })}`
  const signature = sign("sha256", Buffer.from(signing), { key, dsaEncoding: "ieee-p1363" })
  return { Authorization: `vapid t=${signing}.${b64url(signature)}, k=${b64url(point)}` }
}

function privateIp(host: string): boolean {
  if (net.isIPv4(host)) {
    const [a, b] = host.split(".").map(Number)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    )
  }
  const lower = host.toLowerCase()
  return (
    lower === "::" ||
    lower === "::1" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe80") ||
    lower.startsWith("::ffff:")
  )
}

/**
 * Whether an endpoint is a public https address by its own spelling: the host posts to whatever it
 * is handed. A name is only checked to look like one here; `reachesPublic` resolves it.
 */
export function publicEndpoint(endpoint: string): boolean {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  if (url.protocol !== "https:" || url.username || url.password) return false
  const host = url.hostname.replace(/^\[|\]$/g, "")
  if (!host || host === "localhost") return false
  if (/\.(local|internal|localhost)$/i.test(host)) return false
  if (net.isIP(host)) return !privateIp(host)
  return host.includes(".")
}

/** What a host name resolves to: every address, as `dns.lookup` answers with `all`. */
export type Lookup = (host: string) => Promise<string[]>

export const systemLookup: Lookup = async (host) =>
  (await dnsLookup(host, { all: true, verbatim: true })).map((answer) => answer.address)

/**
 * Whether an endpoint is a public https address once its name is resolved: a name that answers
 * with any private, loopback or link-local address (such as `127.0.0.1.nip.io`) is refused, as is
 * one that doesn't resolve. Asked on subscribe and again before every post, since what a name
 * answers can change.
 */
export async function reachesPublic(
  endpoint: string,
  lookup: Lookup = systemLookup,
): Promise<boolean> {
  if (!publicEndpoint(endpoint)) return false
  const host = new URL(endpoint).hostname.replace(/^\[|\]$/g, "")
  if (net.isIP(host)) return true
  let addresses: string[]
  try {
    addresses = await lookup(host)
  } catch {
    return false
  }
  return (
    addresses.length > 0 &&
    addresses.every((address) => net.isIP(address) !== 0 && !privateIp(address))
  )
}

/** A topic the push service collapses on: at most 32 characters of base64url. */
export function topicOf(text: string): string {
  return b64url(createHash("sha256").update(text).digest().subarray(0, 18))
}

export type Fetch = typeof fetch

/** One message to one subscription. The push service's status, or null if it didn't answer. */
export async function sendWebPush(
  fetchImpl: Fetch,
  row: WebSubscription,
  payload: Record<string, unknown>,
  topic: string,
  lookup: Lookup = systemLookup,
): Promise<number | null> {
  try {
    if (!(await reachesPublic(row.endpoint, lookup))) return null
    const body = encrypt(Buffer.from(JSON.stringify(payload)), row.p256dh, row.auth)
    const response = await fetchImpl(row.endpoint, {
      method: "POST",
      headers: {
        ...vapidHeaders(row.endpoint, row.vapid_key, row.subject),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_SECONDS),
        Urgency: "high",
        // A newer message about the same wait replaces one still queued.
        Topic: topic,
      },
      body: new Uint8Array(body),
      redirect: "manual",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
    await response.body?.cancel().catch(() => {})
    return response.status
  } catch {
    return null
  }
}
