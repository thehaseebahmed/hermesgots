/**
 * The synced documents' transport port: a named document read, written over its etag, or deleted.
 *
 * The app's sync engine talks to this port, so its Netlify and host implementations share one
 * contract. It imports nothing, so `scripts/test-doc-contract.mjs` runs it pure.
 */

export interface DocTransport {
  getDoc<T>(doc: string): Promise<{ etag?: string; data: T } | null>
  /** Writes over the version read (`etag`), or creates it. False when someone else wrote first. */
  putDoc(doc: string, data: unknown, etag?: string): Promise<boolean>
  deleteDoc(doc: string): Promise<void>
}

/** One request to a document endpoint, with the document's JSON body when it has one. */
export type DocRequest = (method: string, doc: string, body?: unknown) => Promise<Response>

/** Builds a document transport over an endpoint that keeps the etag and 412 contract. */
export function documentTransport(
  request: DocRequest,
  failure: (response: Response) => Promise<Error>,
): DocTransport {
  return {
    async getDoc<T>(doc: string): Promise<{ etag?: string; data: T } | null> {
      const response = await request("GET", doc)
      if (response.status === 404) return null
      if (!response.ok) throw await failure(response)
      return response.json()
    },
    async putDoc(doc: string, data: unknown, etag?: string) {
      // POST because the Hermes API server's CORS allows GET, POST, DELETE and OPTIONS only.
      const response = await request("POST", doc, { data, etag })
      if (response.status === 412) return false
      if (!response.ok) throw await failure(response)
      return true
    },
    async deleteDoc(doc: string) {
      const response = await request("DELETE", doc)
      if (!response.ok) throw await failure(response)
    },
  }
}
