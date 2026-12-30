/**
 * The one-time import of the deprecated app's sealed Netlify documents onto this device's sync
 * host: on the first link, read the old Identity session and data key, pull `bots`, `prompts`,
 * `settings`, `shares` and `code`, unseal each with the old key and merge each into the host's
 * plaintext document. A device without the old session or key skips quietly; a failed write leaves
 * the import pending for the next sync.
 */
import { CapacitorHttp } from "@capacitor/core"

import type { DocTransport } from "./doc-transport.ts"
import { READ_TIMEOUT_MS } from "./freshness.ts"
import { nfJwtFromCookie } from "./identity-session.ts"
import { legacyDocCodec } from "./legacy-doc-codec.ts"
import { readLocal, writeLocal } from "./local.ts"
import type { Doc } from "./merge.ts"
import { isNative } from "./platform.ts"
import { plaintextCodec, syncDocument, type SyncDocument } from "./sync-engine.ts"

/** The deprecated app's sealed Netlify documents; `appearance` is not one of them. */
const OLD_DOCUMENTS = ["bots", "prompts", "settings", "shares", "code"] as const satisfies readonly SyncDocument[]

/** Set once every old document has landed, so later sync passes never ask Netlify again. */
export const LEGACY_IMPORT_DONE_KEY = "legacy-import-done"
const DONE = "1"

const OLD_DATABASE = "gots"
const OLD_VAULT_STORE = "vault"
const OLD_KEY_ROW = "key"
const OLD_ANDROID_TOKENS_KEY = "gots-identity"

/** The old data key and the old account id its documents' associated data names. */
export interface LegacyKey {
  userId: string
  key: CryptoKey
}

/** Reads one sealed old document, or null when the old account never wrote it. */
export type LegacyDocReader = (
  session: string,
  doc: SyncDocument,
) => Promise<unknown | null> | unknown | null

export interface LegacyImportOptions {
  readSession: () => Promise<string | null> | string | null
  readKey: () => Promise<LegacyKey | null> | LegacyKey | null
  readDoc: LegacyDocReader
  host: DocTransport
}

export type LegacyImportResult = "done" | "imported" | "skipped"

export interface NativeResponse {
  status: number
  data: unknown
}

/** A request sent through Capacitor's native HTTP client, so CORS does not apply on Android. */
export type NativeRequest = (
  method: string,
  url: string,
  options?: { headers?: Record<string, string>; data?: unknown },
) => Promise<NativeResponse>

async function capacitorRequest(
  method: string,
  url: string,
  options: { headers?: Record<string, string>; data?: unknown } = {},
): Promise<NativeResponse> {
  return CapacitorHttp.request({ method, url, ...options })
}

export function legacyImportDone() {
  return readLocal(LEGACY_IMPORT_DONE_KEY) === DONE
}

function tokenFromCookie(cookie: string): string | null {
  return nfJwtFromCookie(cookie)
}

interface NativeTokens {
  access?: unknown
  refresh?: unknown
  expiresAt?: unknown
}

function oldAndroidTokens(): NativeTokens | null {
  try {
    const raw = globalThis.localStorage?.getItem(OLD_ANDROID_TOKENS_KEY) ?? null
    if (!raw) return null
    const tokens = JSON.parse(raw) as NativeTokens
    return tokens && typeof tokens === "object" ? tokens : null
  } catch {
    return null
  }
}

function parseNativeData(data: unknown): unknown {
  if (typeof data !== "string") return data
  try {
    return JSON.parse(data)
  } catch {
    return data
  }
}

export interface LegacySessionOptions {
  /** The old Netlify deploy, for refreshing an expired Android token. */
  site?: string
  request?: NativeRequest
  now?: number
}

async function refreshNativeTokens(
  tokens: NativeTokens,
  { site = "", request = capacitorRequest, now = Date.now() }: LegacySessionOptions,
): Promise<string | null> {
  const refresh = typeof tokens.refresh === "string" ? tokens.refresh : ""
  if (!site || !refresh) return null
  try {
    const response = await request("POST", `${site.replace(/\/+$/, "")}/.netlify/identity/token`, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      data: { grant_type: "refresh_token", refresh_token: refresh },
    })
    if (response.status !== 200) return null
    const body = parseNativeData(response.data) as Record<string, unknown> | null
    const access = typeof body?.access_token === "string" ? body.access_token : ""
    const nextRefresh = typeof body?.refresh_token === "string" ? body.refresh_token : ""
    if (!access || !nextRefresh) return null
    const expiresIn = Number(body?.expires_in)
    const next: NativeTokens = {
      access,
      refresh: nextRefresh,
      expiresAt: now + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
    }
    try {
      globalThis.localStorage?.setItem(OLD_ANDROID_TOKENS_KEY, JSON.stringify(next))
    } catch {
      // A token kept only for this pass still imports this time.
    }
    return access
  } catch {
    return null
  }
}

/**
 * The old Netlify Identity session's access token: the `nf_jwt` cookie `@netlify/identity` writes
 * on the web, or the deprecated Android app's `gots-identity` local tokens. An expired Android
 * token is refreshed through native HTTP and kept again; an unusable one is no session.
 */
export async function readLegacySession(
  native = isNative(),
  options: LegacySessionOptions = {},
): Promise<string | null> {
  if (native) {
    const tokens = oldAndroidTokens()
    const access = typeof tokens?.access === "string" ? tokens.access : ""
    if (!tokens || !access) return null
    const now = options.now ?? Date.now()
    const expiresAt = typeof tokens.expiresAt === "number" ? tokens.expiresAt : 0
    if (expiresAt - now > 60_000) return access
    return refreshNativeTokens(tokens, options)
  }
  return tokenFromCookie(typeof document === "undefined" ? "" : document.cookie)
}

/** Negative old-key lookups, by factory, so a missing old database is not reopened every pass. */
const missingKeyFactories = new WeakSet<IDBFactory>()

/**
 * The old data key from the deprecated app's `gots` IndexedDB database, `vault` row `key`. A
 * missing database is left uncreated; one from before the vault ever existed is left untouched.
 */
export function readLegacyKey(
  factory: IDBFactory | undefined = globalThis.indexedDB,
): Promise<LegacyKey | null> {
  if (!factory || missingKeyFactories.has(factory)) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const none = () => {
      missingKeyFactories.add(factory)
      resolve(null)
    }
    let created = false
    const opening = factory.open(OLD_DATABASE)
    opening.onupgradeneeded = (event) => {
      created = event.oldVersion === 0
    }
    opening.onerror = () => reject(opening.error ?? new Error("Couldn't open the old database"))
    opening.onsuccess = () => {
      const database = opening.result
      if (!database.objectStoreNames.contains(OLD_VAULT_STORE)) {
        database.close()
        if (!created) {
          none()
          return
        }
        const removing = factory.deleteDatabase(OLD_DATABASE)
        removing.onsuccess = removing.onerror = removing.onblocked = none
        return
      }
      const transaction = database.transaction(OLD_VAULT_STORE, "readonly")
      const request = transaction.objectStore(OLD_VAULT_STORE).get(OLD_KEY_ROW)
      request.onerror = () => {
        database.close()
        reject(request.error ?? new Error("Couldn't read the old vault key"))
      }
      request.onsuccess = () => {
        const row = request.result as { userId?: unknown; key?: unknown } | undefined
        database.close()
        if (row && typeof row.userId === "string" && row.userId && row.key) {
          resolve({ userId: row.userId, key: row.key as CryptoKey })
        } else {
          none()
        }
      }
    }
  })
}

/** Reads a sealed old document from the old Netlify sync function with the old session. */
export function legacyNetlifyDocs(
  baseUrl: string,
  options: { native?: boolean; request?: NativeRequest } = {},
): LegacyDocReader {
  const site = baseUrl.replace(/\/+$/, "")
  const native = options.native ?? isNative()
  const request = options.request ?? capacitorRequest
  return async (session, doc) => {
    const url = `${site}/.netlify/functions/sync?${new URLSearchParams({ doc })}`
    if (native) {
      const response = await request("GET", url, {
        headers: { Authorization: `Bearer ${session}` },
      })
      if (response.status === 404) return null
      const body = parseNativeData(response.data) as
        | { data?: unknown; error?: unknown }
        | null
      if (response.status < 200 || response.status >= 300) {
        const message =
          typeof body?.error === "string" && body.error
            ? body.error
            : `The old sync answered ${response.status}`
        throw new Error(message)
      }
      return body?.data ?? null
    }
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${session}` },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    })
    if (response.status === 404) return null
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null
      const message =
        typeof body?.error === "string" && body.error
          ? body.error
          : `The old sync answered ${response.status}`
      throw new Error(message)
    }
    const body = (await response.json()) as { data?: unknown }
    return body.data ?? null
  }
}

/**
 * Merges each old sealed document into its host document, keeping anything the host already has
 * that is newer. Marks the device done only after all five documents land.
 */
export async function importLegacyDocuments({
  readSession,
  readKey,
  readDoc,
  host,
}: LegacyImportOptions): Promise<LegacyImportResult> {
  if (legacyImportDone()) return "done"
  let session: string | null
  let legacyKey: LegacyKey | null
  try {
    session = await readSession()
    if (!session) return "skipped"
    legacyKey = await readKey()
  } catch {
    return "skipped"
  }
  if (!legacyKey) return "skipped"
  const codec = legacyDocCodec(legacyKey.key, legacyKey.userId)
  const reads = await Promise.all(
    OLD_DOCUMENTS.map(
      async (
        doc,
      ): Promise<{ doc: SyncDocument; entries: Doc<unknown> } | "unavailable" | null> => {
        try {
          const sealed = await readDoc(session, doc)
          if (sealed === null || sealed === undefined) return null
          return { doc, entries: await codec.decode<unknown>(doc, sealed) }
        } catch {
          // An unusable old session (expired, refused, unreachable) skips the import with no error.
          return "unavailable" as const
        }
      },
    ),
  )
  if (reads.some((one) => one === "unavailable")) return "skipped"
  await Promise.all(
    reads
      .filter(
        (one): one is { doc: SyncDocument; entries: Doc<unknown> } =>
          one !== null && one !== "unavailable",
      )
      .map(({ doc, entries }) =>
        syncDocument<unknown>(
          host,
          plaintextCodec,
          doc,
          async () => entries,
          async () => {},
        ),
      ),
  )
  writeLocal(LEGACY_IMPORT_DONE_KEY, DONE)
  return "imported"
}

/** The app-facing import: the old browser/Android session, key and Netlify reader, one host. */
export function importLegacyNetlify(baseUrl: string, host: DocTransport) {
  return importLegacyDocuments({
    readSession: () => readLegacySession(isNative(), { site: baseUrl }),
    readKey: () => readLegacyKey(),
    readDoc: legacyNetlifyDocs(baseUrl),
    host,
  })
}
