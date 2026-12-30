/**
 * A bot's speech-to-text model on its host, through its Gots plugin: the model a local take is heard
 * on and the catalogue around it (`GET speech`'s `model` and `models`), the providers its `stt` block
 * offers with each one's catalogue, and the writes that move a pick — `POST speech` for the local
 * model, `POST stt` for a cloud provider and its model (the plugin's `speech.py`).
 *
 * Every write ends on the host's fresh `GET speech` answer rather than on words assembled here, so
 * a row's "in use" and the line under it are the host's own reading of its config.
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import type { ModelMenu } from "@/chat-next/api"
import type { ModelChoice } from "@/lib/db"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import { speechProviderLabel } from "@/lib/stt-providers"

/** The feature a host advertises when it names the model a take is heard on. */
export const SPEECH_MODEL = "speech_model"
/** The host advertises its speech-to-text provider settings and model catalogue. */
export const STT_SETTINGS = "stt_settings"

/** One model the host could hear a take on, as its own catalogue lists it. */
export interface SpeechModelRow {
  name: string
  /** The download it costs, in megabytes, where the host names one. */
  sizeMb: number | null
  /** Whether this is the model the host hears on now. */
  inUse: boolean
  /** Whether it downloads on the next take: in use, and not yet on disk. */
  downloading: boolean
  /** What this host timed it at, in times realtime, or null where nobody timed it (ADR 0075). */
  realtime: number | null
  /** Whether the measurement says it keeps up with speech. */
  keepsUp: boolean | null
  /** The host's own pick for a machine like this one, weighted by the download. */
  recommended: boolean
}

/** One provider a pick can choose: who hears a take, and the models it can be heard on. */
export interface SpeechProvider {
  /** The provider as Hermes spells it: `local`, `groq`, … */
  name: string
  /** What the row reads: `Local`, `Groq`, `OpenAI`, … */
  label: string
  /** The models the host lists for it, in its own order. */
  models: SpeechModelRow[]
  /** The model this provider holds, or "" where the host names none. */
  inUse: string
  /** Whether this provider is the one hearing the bot's takes now. */
  chosen: boolean
  /** The host holds no key for it, so it can't hear a take until one is written. */
  keyless: boolean
}

/** The host's speech read, as this app draws it. */
export interface SpeechRead {
  /** The model a local take is heard on: `stt.local.model`, or the host's default. */
  model: string
  /** The providers a pick offers, `local` first, each with its catalogue. */
  providers: SpeechProvider[]
  /** The provider Hermes resolves for this bot: its name, and whether a take leaves the host. */
  provider: { name: string; cloud: boolean }
}

type Bag = Record<string, unknown>

const recordOf = (raw: unknown): Bag =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Bag) : {}

/** The field a provider's model is held under: ElevenLabs' is `model_id`, everyone else's `model`. */
const MODEL_FIELD: Record<string, string> = { elevenlabs: "model_id" }

function modelKey(provider: string) {
  return `stt.${provider}.${MODEL_FIELD[provider] ?? "model"}`
}

function rowsOf(raw: unknown): SpeechModelRow[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((one) => {
    const row = recordOf(one)
    if (typeof row.name !== "string" || !row.name) return []
    const measured = recordOf(row.measured)
    return [
      {
        name: row.name,
        sizeMb: typeof row.size_mb === "number" ? row.size_mb : null,
        inUse: row.in_use === true,
        downloading: row.downloading === true,
        realtime: typeof measured.realtime === "number" ? measured.realtime : null,
        keepsUp: typeof row.keeps_up === "boolean" ? row.keeps_up : null,
        recommended: row.recommended === true,
      },
    ]
  })
}

/** A catalogue of names, as Hermes ships one per vendor: nothing is known of its size or speed. */
function namedRows(names: unknown): SpeechModelRow[] {
  if (!Array.isArray(names)) return []
  return names.flatMap((one): SpeechModelRow[] =>
    typeof one === "string" && one
      ? [
          {
            name: one,
            sizeMb: null,
            inUse: false,
            downloading: false,
            realtime: null,
            keepsUp: null,
            recommended: false,
          },
        ]
      : [],
  )
}

function scalar(map: Bag, key: string): string {
  const value = map[key]
  return typeof value === "string" ? value.trim() : ""
}

/**
 * The host's answer as this app reads it, forgivingly: a field the plugin doesn't send is left out,
 * so a host from before the `stt` block offers the one local provider its `model` names.
 */
export function speechOf(raw: unknown): SpeechRead {
  const answer = recordOf(raw)
  const held = recordOf(answer.speech ?? answer)
  const stt = recordOf(held.stt)
  const provider = recordOf(held.provider)
  const values = recordOf(stt.values)
  const defaults = recordOf(stt.defaults)
  const catalogues = recordOf(stt.models)
  const model = typeof held.model === "string" ? held.model.trim() : ""
  const local = rowsOf(held.models)
  const choices = Array.isArray(stt.choices) ? stt.choices : []
  const named = choices.flatMap((one) => {
    const row = recordOf(one)
    return typeof row.name === "string" && row.name
      ? [{ name: row.name, keyless: row.key_set === false }]
      : []
  })
  const offered = named.length ? named : [{ name: "local", keyless: false }]
  const resolved = typeof provider.name === "string" ? provider.name.trim() : ""
  const providers = offered.map((choice): SpeechProvider => {
    const here = choice.name === "local"
    const models = here
      ? local.length
        ? local
        : namedRows(catalogues.local)
      : namedRows(catalogues[choice.name])
    const pick = here
      ? model
      : scalar(values, modelKey(choice.name)) || scalar(defaults, modelKey(choice.name))
    return {
      name: choice.name,
      label: speechProviderLabel(choice.name),
      models,
      inUse: pick,
      chosen: resolved === choice.name,
      keyless: choice.keyless,
    }
  })
  return {
    model,
    providers,
    provider: { name: resolved, cloud: provider.cloud === true },
  }
}

/**
 * Who hears a bot's takes, as `provider/model` — the provider Hermes resolves, and the model that
 * provider holds. A host that names no provider is heard locally, which is what `local` says; a
 * read that names no model at all says nothing rather than naming an empty one.
 */
export function speechLine(read: SpeechRead | undefined): string {
  if (!read) return ""
  const { name, cloud } = read.provider
  if (!cloud || !name) return read.model ? `local/${read.model}` : ""
  const held = read.providers.find((one) => one.name === name)?.inUse ?? ""
  return held ? `${name}/${held}` : name
}

/** The download a pick is weighed on, in the units a download is read in. */
export function modelSize(sizeMb: number | null): string {
  if (sizeMb === null) return ""
  if (sizeMb >= 1024) return `${(sizeMb / 1024).toFixed(1)} GB`
  return `${Math.round(sizeMb)} MB`
}

/** How fast a model hears speech: `16× realtime`, which is what a pick is really between. */
export function modelSpeed(realtime: number | null): string {
  if (realtime === null) return ""
  const shown = realtime >= 10 ? Math.round(realtime) : realtime.toFixed(1).replace(/\.0$/, "")
  return `${shown}× realtime`
}

/** What a row's own line says: the download, how it was timed here, and nothing nobody measured. */
export function modelDetail(row: SpeechModelRow): string {
  return [modelSize(row.sizeMb), row.realtime !== null ? modelSpeed(row.realtime) : ""]
    .filter(Boolean)
    .join(" · ")
}

/**
 * Whether a row is the one in play, and what it should say: the host's own flags are read here
 * rather than inferred, so a model that is still downloading or too slow on this machine says so.
 */
export function modelMark(row: SpeechModelRow): string | null {
  if (row.inUse && row.downloading) return "In use · downloads on the next take"
  if (row.inUse) return row.keepsUp === false ? "In use · too slow on this host" : "In use"
  if (row.keepsUp === false) return "Too slow on this host"
  if (row.recommended) return "Recommended"
  return null
}

/**
 * The speech providers as the model chooser's own menu, so the row opens the same picker as Model
 * and Fallback model: each provider that lists a model, `local` first. A provider whose key the
 * host doesn't hold is left out — a pick of it could hear nothing — unless it is the one hearing
 * the takes already, which a bot keeps until a key lands on the host.
 */
export function speechMenu(read: SpeechRead | undefined): ModelMenu | undefined {
  if (!read) return undefined
  return {
    model: read.model || undefined,
    providers: read.providers
      .filter((one) => one.models.length > 0 && (!one.keyless || one.chosen))
      .map((one) => ({
        slug: one.name,
        name: one.label,
        models: one.models.map((row) => row.name),
      })),
  }
}

/**
 * What one speech model's row says under its name, where the catalogue has nothing to rank it by:
 * the download, how this host timed it, and whether it is the one in play. Only the provider hearing
 * the takes marks its model as in use, since the host's own flag follows `stt.local.model` whatever
 * provider it resolves.
 */
export function speechDetail(read: SpeechRead | undefined, provider: string, model: string) {
  const held = read?.providers.find((one) => one.name === provider)
  const row = held?.models.find((one) => one.name === model)
  if (!held || !row) return ""
  const mark = held.chosen ? modelMark(row) : row.recommended ? "Recommended" : ""
  return [modelDetail(row), mark ?? ""].filter(Boolean).join(" · ")
}

/** The speech pick as the chooser ticks it: who hears this bot's takes, and on what. */
export function speechPick(read: SpeechRead | undefined): ModelChoice | undefined {
  if (!read) return undefined
  const name = read.provider.cloud && read.provider.name ? read.provider.name : "local"
  const held = read.providers.find((one) => one.name === name)?.inUse
  return held ? { provider: name, model: held } : undefined
}

/** The host's speech read: the model, the catalogue and the providers it offers. */
export async function readSpeech(host: HostConnection, signal?: AbortSignal) {
  return speechOf(await pluginCall(host, "/speech", { signal }))
}

/** Writes one speech setting, answering nothing this app draws from: the read that follows is. */
async function writeSetting(host: HostConnection, key: string, value: string) {
  await pluginCall(host, "/stt", {
    body: { key, value },
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/**
 * Makes `provider`'s `model` what hears this bot's takes, and answers the host as it then reads.
 *
 * The local model is the host's own `stt.local.model`, which `POST speech` writes after checking it
 * against the catalogue; a cloud provider is two settings, the provider and then its model, since
 * the model key belongs to the provider. `hearing` is the provider the read the screen already holds
 * says is in place, so a pick that changes only the model is one write.
 */
export async function changeSpeech(
  host: HostConnection,
  provider: string,
  model: string,
  hearing: string,
  explicitly = false,
): Promise<SpeechRead> {
  if (provider === "local") {
    const answer = speechOf(
      await pluginCall(host, "/speech", {
        body: { model },
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      }),
    )
    if (explicitly || (hearing && hearing !== "local" && hearing !== "none")) {
      await writeSetting(host, "stt.provider", "local")
      return readSpeech(host, AbortSignal.timeout(WRITE_TIMEOUT_MS))
    }
    return answer
  }
  if (hearing !== provider && !explicitly) await writeSetting(host, "stt.provider", provider)
  if (model) await writeSetting(host, modelKey(provider), model)
  if (explicitly) await writeSetting(host, "stt.provider", provider)
  return readSpeech(host, AbortSignal.timeout(WRITE_TIMEOUT_MS))
}
