/**
 * The `stt` block of a bot's speech read: the keys its Hermes `config.yaml` files under `stt`, the
 * defaults behind the ones the file leaves out, and which provider its own resolver picked.
 *
 * The screen that drew this section is gone — a bot's Speech-to-text is the host's `stt` config tab
 * now, drawn from the schema like every other (ADR 0234) — so this is what the Dictation section
 * still reads: whether the host carries the block at all, and the model a cloud provider holds.
 * Import-free but for the shared value rules, so the unit tier pins it without a host.
 */

import { scalarsOf } from "./settings-values.ts"

/** The feature a host advertises when it carries the speech settings beyond the model. */
export const STT_SETTINGS = "stt_settings"

/** The feature a host advertises when a provider's API key can be written from the app. */
export const STT_KEYS = "stt_keys"

/** One setting's value: what the file says, or what Hermes does with nothing written. */
export type SttValue = string | number | boolean | null

/**
 * One speech provider the bot can be given a key for, as its host lists it (`plugin/speech.py`):
 * the name a key and an address are written against, the key as the mask the host made of it, and
 * the address this bot holds where the host's runtime reads one out of the provider's own section.
 *
 * A bot's profile draws these rows and the screen behind each one (ADR 0256), so the two settings a
 * provider needs to work are read here rather than on the host's schema tab, which draws neither.
 */
export interface SttProvider {
  /** The provider's name, which is the id its key and its address are written against. */
  name: string
  /** `mask_secret`'s output — `sk-o...c123`, or `***` under its floor — or null where unset. */
  masked: string | null
  /**
   * The address the bot holds for this provider, or `undefined` where the host's runtime reads none
   * for it: groq and mistral dial an address of Hermes's own, so no field is drawn for either. A
   * host from before the read sent this field at all, which is the same absence.
   */
  baseUrl?: string
  /** The variable the provider's key lives in, which the screen labels its key field with. */
  env?: string
  /** Whether the host holds this provider's key, where it could say — never the key itself. */
  keySet?: boolean
}

/** The `stt` block as the app keeps it, whatever it was drawn on. */
export interface SttSettings {
  /** Only the keys the file really holds. */
  values: Record<string, SttValue>
  /** Hermes's own default for every key the host names. */
  defaults: Record<string, SttValue>
  /** The providers a key can be set for, in the host's own order — every block of settings but `local`. */
  providers: SttProvider[]
  provider: {
    /** What Hermes's resolver answers: a provider's name, `none`, or nothing where it couldn't ask. */
    name: string
    /** The pick the file holds, if any: `null` is Automatic. */
    explicit: string | null
    /** The host's own sentence for why nothing usable is there. */
    reason: string | null
  }
  /**
   * The providers a pick can choose, `local` first and then the host's own, each saying whether the
   * host holds a key for it — a provider whose key it doesn't hold can't hear a take.
   */
  choices: { name: string; keySet?: boolean }[]
  /** Each provider's model catalogue, where Hermes ships one (`local`'s is its whisper family). */
  models: Record<string, string[]>
}

/**
 * A host's answer as the app reads it, forgivingly: a field the plugin doesn't send is left out, so a
 * host that carries no `stt` block has none here and its row reads as the model alone.
 */
export function readStt(raw: unknown): SttSettings | undefined {
  const block = (raw ?? {}) as Record<string, unknown>
  if (typeof block !== "object" || Array.isArray(block)) return undefined
  const values = scalarsOf(block.values) as Record<string, SttValue>
  const defaults = scalarsOf(block.defaults) as Record<string, SttValue>
  if (!Object.keys(defaults).length) return undefined
  const provider = (block.provider ?? {}) as Record<string, unknown>
  return {
    values,
    defaults,
    providers: Array.isArray(block.providers) ? block.providers.flatMap(providerOf) : [],
    provider: {
      name: typeof provider.name === "string" ? provider.name : "",
      explicit: typeof provider.explicit === "string" ? provider.explicit : null,
      reason: typeof provider.reason === "string" ? provider.reason : null,
    },
    choices: choicesOf(block.choices),
    models: cataloguesOf(block.models),
  }
}

/**
 * One provider entry as the app reads it, or nothing where it names no provider: a row the app
 * cannot address is no row, since a key and an address are both written against that name.
 *
 * `baseUrl` is kept only where the host sent one — a provider that dials an address of Hermes's own,
 * and a host from before the read, both leave the field out, and the app draws no field for either.
 */
function providerOf(raw: unknown): SttProvider[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return []
  const row = raw as Record<string, unknown>
  if (typeof row.name !== "string" || !row.name) return []
  return [
    {
      name: row.name,
      masked: typeof row.masked === "string" && row.masked ? row.masked : null,
      ...(typeof row.base_url === "string" ? { baseUrl: row.base_url } : {}),
      ...(typeof row.env === "string" && row.env ? { env: row.env } : {}),
      ...(typeof row.key_set === "boolean" ? { keySet: row.key_set } : {}),
    },
  ]
}

/** The providers a pick offers, each with whether the host holds a key for it. */
function choicesOf(raw: unknown): SttSettings["choices"] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((one) => {
      const row = (one ?? {}) as Record<string, unknown>
      if (typeof row.name !== "string" || !row.name) return null
      return {
        name: row.name,
        ...(typeof row.key_set === "boolean" ? { keySet: row.key_set } : {}),
      }
    })
    .filter((one): one is { name: string; keySet?: boolean } => one !== null)
}

/** Each provider's model catalogue, where the host names one. */
function cataloguesOf(raw: unknown): Record<string, string[]> {
  const map = (raw ?? {}) as Record<string, unknown>
  const out: Record<string, string[]> = {}
  for (const [name, models] of Object.entries(map)) {
    if (!Array.isArray(models)) continue
    const named = models.filter((one): one is string => typeof one === "string" && Boolean(one))
    if (named.length) out[name] = named
  }
  return out
}

/** The field a provider holds its model under, where its own schema names it something else. */
const MODEL_FIELD: Record<string, string> = { elevenlabs: "model_id" }

/** The key a provider's model is held under, spelled the way that provider's schema spells it. */
export function providerModelKey(name: string): string {
  return `stt.${name}.${MODEL_FIELD[name] ?? "model"}`
}
