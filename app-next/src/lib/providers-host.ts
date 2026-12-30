/**
 * A bot's model provider keys on its host, through its Gots plugin (`/llm-providers`): the block
 * read once, and each write answering that block again. A key reaches the app only as the mask the
 * host made of it. The routes are today's app's (`app/src/lib/hermes.ts`).
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { readLlmProviders, type LlmProviders } from "@/lib/llm-providers"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import { useRead } from "@/lib/use-read"

const block = (answer: unknown): LlmProviders => {
  const read = readLlmProviders((answer as { llm?: unknown } | null)?.llm ?? null)
  if (!read) throw new Error("The host answered without its providers.")
  return read
}
const writing = () => AbortSignal.timeout(WRITE_TIMEOUT_MS)

export async function readProviders(host: HostConnection, signal?: AbortSignal) {
  return block(await pluginCall(host, "/llm-providers", { signal }))
}

/** Replaces one key: a provider's slug, or an endpoint's `custom:<id>`. */
export async function setProviderKey(host: HostConnection, target: string, key: string) {
  return block(
    await pluginCall(host, "/llm-providers/key", { body: { target, key }, signal: writing() }),
  )
}

/** Points a provider at another address; an empty one goes back to the provider's own. */
export async function setProviderAddress(host: HostConnection, target: string, baseUrl: string) {
  return block(
    await pluginCall(host, "/llm-providers/base-url", {
      body: { target, base_url: baseUrl },
      signal: writing(),
    }),
  )
}

export async function removeProviderKey(host: HostConnection, target: string) {
  return block(
    await pluginCall(host, `/llm-providers/key/${encodeURIComponent(target)}`, {
      method: "DELETE",
      signal: writing(),
    }),
  )
}

/** The read the profile and the Providers page each make, so both say the same. */
export function useProviders(host: HostConnection | undefined, name: string, on: boolean) {
  return useRead(
    (signal) =>
      host && on ? readProviders(host, signal) : new Promise<LlmProviders>(() => undefined),
    `Couldn’t read ${name}’s providers.`,
    host && on ? `${host.baseUrl}\n${host.apiKey}` : "",
  )
}
