/**
 * A bot's speech-to-text provider keys on its host, through its Gots plugin: the speech read
 * (`/speech`) carrying the `stt` block, and the routes that write one provider's key and address.
 * Every write answers the `stt` block the host now holds. A key reaches the app only as a mask.
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import {
  readSttProviders as providersFrom,
  sttBlockOf,
  type SttProvider,
} from "@/lib/stt-providers"
import { useRead } from "@/lib/use-read"

const writing = () => AbortSignal.timeout(WRITE_TIMEOUT_MS)
const providersOf = (answer: unknown): SttProvider[] => providersFrom(sttBlockOf(answer))

export async function readSttProviders(
  host: HostConnection,
  signal?: AbortSignal,
): Promise<SttProvider[]> {
  return providersOf(await pluginCall(host, "/speech", { signal }))
}

/** Replaces one speech provider's key, through the host's own credential lifecycle. */
export async function setSttProviderKey(
  host: HostConnection,
  provider: string,
  key: string,
): Promise<SttProvider[]> {
  return providersOf(
    await pluginCall(host, "/stt/key", {
      body: { provider, key },
      signal: writing(),
    }),
  )
}

export async function removeSttProviderKey(
  host: HostConnection,
  provider: string,
): Promise<SttProvider[]> {
  return providersOf(
    await pluginCall(host, `/stt/key/${encodeURIComponent(provider)}`, {
      method: "DELETE",
      signal: writing(),
    }),
  )
}

/** Points a speech provider at another address, or back at its own when cleared. */
export async function setSttProviderAddress(
  host: HostConnection,
  provider: string,
  base_url: string,
): Promise<SttProvider[]> {
  return providersOf(
    await pluginCall(host, "/stt/base-url", {
      body: { provider, base_url },
      signal: writing(),
    }),
  )
}

/** The read the profile and the Providers page each make, where the host can write speech keys. */
export function useSttProviders(host: HostConnection | undefined, name: string, on: boolean) {
  return useRead(
    (signal) =>
      host && on ? readSttProviders(host, signal) : new Promise<SttProvider[]>(() => undefined),
    `Couldn’t read ${name}’s speech providers.`,
    host && on ? `${host.baseUrl}\n${host.apiKey}` : "",
  )
}
