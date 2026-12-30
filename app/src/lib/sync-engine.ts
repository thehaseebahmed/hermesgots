import type { DocTransport } from "./doc-transport.ts"
import { mergeDocs, type Doc, type Entry } from "./merge.ts"

/**
 * The synced documents' engine: one document's pull, merge and etag-checked write with retry.
 * The transport moves the stored bytes and the codec turns them into entries, so the engine knows
 * neither sealing nor the account that owns a document.
 */

/** Turns a stored document into its entries and back. */
export interface DocCodec {
  decode<T>(doc: string, data: unknown): Promise<Doc<T>>
  encode<T>(doc: string, entries: Doc<T>): Promise<unknown>
}

/** The document names the host serves; `vault` and `inbox` are retired. */
export const SYNC_DOCUMENTS = ["bots", "prompts", "settings", "shares", "code", "appearance"] as const

export type SyncDocument = (typeof SYNC_DOCUMENTS)[number]

/** The host stores plaintext JSON objects, so the codec adds nothing to the entries. */
export const plaintextCodec: DocCodec = {
  async decode<T>(_doc: string, data: unknown): Promise<Doc<T>> {
    return data && typeof data === "object" && !Array.isArray(data)
      ? (data as Doc<T>)
      : ({} as Doc<T>)
  },
  async encode<T>(_doc: string, entries: Doc<T>): Promise<unknown> {
    return entries
  },
}

/**
 * Pulls a document, merges it with this device's records and writes it back if this device had
 * anything newer. Retries when another device wrote in between.
 */
export async function syncDocument<T>(
  transport: DocTransport,
  codec: DocCodec,
  name: string,
  local: () => Promise<Doc<T>>,
  apply: (pull: [string, Entry<T>][]) => Promise<void>,
): Promise<Doc<T>> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const remoteDoc = await transport.getDoc<unknown>(name)
    const remote = remoteDoc ? await codec.decode<T>(name, remoteDoc.data) : ({} as Doc<T>)
    const { merged, pull, changed } = mergeDocs(remote, await local())
    if (changed) {
      const data = await codec.encode(name, merged)
      if (!(await transport.putDoc(name, data, remoteDoc?.etag))) continue
    }
    await apply(pull)
    return merged
  }
  throw new Error("Another device kept changing the same data. Try again.")
}

/** Syncs one document's writer: the bots document applies its rows; the others keep the host's copy. */
export type DocumentSync = (transport: DocTransport) => Promise<void>

const emptyLocalDoc = async (): Promise<Doc<unknown>> => ({} as Doc<unknown>)
const ignorePull = async (): Promise<void> => {}

function hostHeldDocument(name: SyncDocument): DocumentSync {
  return async (transport) => {
    await syncDocument<unknown>(transport, plaintextCodec, name, emptyLocalDoc, ignorePull)
  }
}

/** Syncs the six documents concurrently, using each document's handler or keeping the host's copy. */
export async function syncDocuments(
  transport: DocTransport,
  documents: Partial<Record<SyncDocument, DocumentSync>> = {},
): Promise<void> {
  await Promise.all(
    SYNC_DOCUMENTS.map((name) => {
      const run = documents[name] ?? hostHeldDocument(name)
      return run(transport)
    }),
  )
}
