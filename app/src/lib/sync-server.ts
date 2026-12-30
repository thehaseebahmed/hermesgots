/**
 * The host's synced documents, over this device's stored sync server record.
 *
 * The host keeps the six documents plaintext under `/api/plugins/gots/sync/docs/{name}`, guarded by
 * the host's API key. `documentTransport` turns its 404, etag and 412 answers into the engine's
 * contract. The request uses the same plugin URL, Bearer key and timeout pattern as `pluginCall`.
 */
import { documentTransport, type DocTransport } from "./doc-transport.ts"
import { pluginRequest, readRefusal } from "./plugin-request.ts"
import type { SyncServerRecord } from "./setup-step.ts"

/** One document request against a host: HTTP method, document name and the JSON body when present. */
export type HostDocRequest = (method: string, doc: string, body?: unknown) => Promise<Response>

/** One host document request, with the host's Bearer key and a timeout. */
export function syncServerRequest(server: SyncServerRecord): HostDocRequest {
  return (method, doc, body) =>
    pluginRequest({ baseUrl: server.url, apiKey: server.key }, `/sync/docs/${encodeURIComponent(doc)}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body), type: "application/json" }),
    })
}

async function syncFailure(response: Response) {
  const { message } = await readRefusal(response)
  return new Error(message ?? `Sync failed (${response.status})`)
}

/** The host's document transport, over an injectable request for tests. */
export function hostDocs(
  server: SyncServerRecord,
  request: HostDocRequest = syncServerRequest(server),
): DocTransport {
  return documentTransport(request, syncFailure)
}
