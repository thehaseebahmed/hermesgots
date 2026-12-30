/**
 * A bot's speech-to-text providers, as its host's speech read answers them (`plugin/speech.py`): the
 * providers it can be told to hear a take with, each carrying the mask of the key the host holds and
 * the address this bot keeps where its runtime reads one. Import-free so a unit test reads it.
 */
import type { LlmProviders } from "./llm-providers.ts"

/** The feature a host advertises when a speech provider's key can be written from here. */
export const STT_KEYS = "stt_keys"

/** One speech provider the host lists, as `GET speech` and the stt routes answer it. */
export interface SttProvider {
  /** The name a key and an address are written against: `groq`, `openai`, … */
  name: string
  /** `mask_secret`'s output, or null where the host holds no key. */
  masked: string | null
  /** Whether the host says it holds a key, where it can say it apart from the mask. */
  keySet?: boolean
  /** The variable the provider's key lives in (`GROQ_API_KEY`), where the host names one. */
  env?: string
  /** The address this bot holds for the provider, or undefined where its runtime reads none. */
  baseUrl?: string
}

/** One speech provider as a row the profile and the Providers page draw. */
export interface SttProviderRow {
  /** `stt:<name>`, so a speech provider never shares a target with a model provider's slug. */
  target: string
  title: string
  /** The mask the host made of the key, or `""` where it holds none. */
  value: string
  /** Whether the host holds a key for this provider (its mask or its `key_set`). */
  keySet: boolean
  /** The host's line under the title: the variable the key lives in, or the address held. */
  purpose: string
  /** The variable a key is written to, where the host names one. */
  env: string
  /** The provider's address field: the path written and what the bot holds, where it reads one. */
  addressEnv: string
  address: string
  /** Whether the bot holds anything for this provider: a key, or an address of its own. */
  configured: boolean
  /** What the row's value reads: `Key <mask>`, `Set`, or the address it holds. */
  line: string
}

/** The vendors as they spell themselves, and the host's own name with its first letter raised. */
const PROVIDER_LABELS: Record<string, string> = {
  local: "Local",
  local_command: "Whisper CLI",
  openai: "OpenAI",
  groq: "Groq",
  mistral: "Mistral",
  xai: "xAI",
  elevenlabs: "ElevenLabs",
  deepinfra: "DeepInfra",
}

/** What a speech provider is called, as the pick and the profile both spell it. */
export function speechProviderLabel(name: string) {
  return PROVIDER_LABELS[name] ?? (name ? name.charAt(0).toUpperCase() + name.slice(1) : name)
}

/** The prefix a speech provider's target carries. */
const STT_TARGET = "stt:"

/** The target one speech provider is addressed by. */
export function sttTarget(name: string) {
  return `${STT_TARGET}${name}`
}

/** The speech provider a target names, or `""` where it names a model provider instead. */
export function sttProviderOf(target: string) {
  return target.startsWith(STT_TARGET) ? target.slice(STT_TARGET.length) : ""
}

/** The `stt` block from a speech read (`speech.stt`) or a speech key or address write (`stt`). */
export function sttBlockOf(answer: unknown): unknown {
  const held = (answer ?? {}) as { speech?: { stt?: unknown }; stt?: unknown }
  return held.speech?.stt ?? held.stt ?? null
}

function providerOf(raw: unknown): SttProvider[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return []
  const row = raw as Record<string, unknown>
  if (typeof row.name !== "string" || !row.name) return []
  return [
    {
      name: row.name,
      masked: typeof row.masked === "string" && row.masked ? row.masked : null,
      ...(typeof row.key_set === "boolean" ? { keySet: row.key_set } : {}),
      ...(typeof row.env === "string" && row.env ? { env: row.env } : {}),
      ...(typeof row.base_url === "string" ? { baseUrl: row.base_url } : {}),
    },
  ]
}

/** The providers an `stt` block lists, in the host's own order. */
export function readSttProviders(raw: unknown): SttProvider[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return []
  const block = raw as { providers?: unknown }
  return Array.isArray(block.providers) ? block.providers.flatMap(providerOf) : []
}

function byName(rows: SttProviderRow[]): SttProviderRow[] {
  return [...rows].sort((one, other) =>
    one.title.localeCompare(other.title, undefined, { sensitivity: "base" }),
  )
}

/**
 * The speech providers' rows, in name order. A provider whose key lives in the same variable as a
 * model provider's key says which kind it is, since two rows holding one credential would otherwise
 * read as the same provider twice; `local` takes no key and no address, so it is never a row here.
 */
export function sttProviderRows(providers: SttProvider[], llm?: LlmProviders): SttProviderRow[] {
  const held = new Set((llm?.providers ?? []).map((one) => one.env).filter(Boolean))
  const rows: SttProviderRow[] = []
  for (const provider of providers) {
    if (provider.name === "local") continue
    const vendor =
      llm?.providers.find((one) => one.slug === provider.name)?.label ??
      speechProviderLabel(provider.name)
    const shared = Boolean(provider.env && held.has(provider.env))
    const keySet = Boolean(provider.masked) || Boolean(provider.keySet)
    const address = provider.baseUrl?.trim() ?? ""
    const line = provider.masked
      ? `Key ${provider.masked}`
      : provider.keySet
        ? "Set"
        : address
    rows.push({
      target: sttTarget(provider.name),
      title: shared ? `${vendor} (speech-to-text)` : vendor,
      value: provider.masked ?? "",
      keySet,
      purpose: address || provider.env || "",
      env: provider.env ?? "",
      addressEnv: provider.baseUrl !== undefined ? `stt.${provider.name}.base_url` : "",
      address,
      configured: keySet || Boolean(address),
      line,
    })
  }
  return byName(rows)
}
