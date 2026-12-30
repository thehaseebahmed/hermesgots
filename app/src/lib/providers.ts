/**
 * A bot's providers, as its profile lists them (ADR 0256): the API-key providers its Hermes knows,
 * and the speech providers it can be told to hear a take with. One section, two lists, and one screen
 * behind every row — so a target's spelling, what *configured* means and what a row draws are decided
 * here rather than in the components that read them.
 *
 * A provider's settings are its key and, where the host reads one, the address it dials. Both reach
 * this file as the host answered them: the key as `mask_secret`'s mask and never a key, the address
 * whole, since an address is not a secret.
 */

import type { LlmProviders } from "@/lib/llm-providers"
import { speechProviderLabel } from "./speech.ts"
import type { SttProvider } from "@/lib/stt-settings"

/** The two kinds of provider the section draws: what a bot thinks with, and what it hears with. */
export type ProviderKind = "llm" | "stt"

/** One provider, as a row of the section and of the sheet that adds one. */
export interface ProviderRow {
  /** The address its settings are written to: `llm:<slug>` for a provider, `stt:<name>` for a voice. */
  target: string
  kind: ProviderKind
  /**
   * The provider's name: the host's label for a model provider, its own name for a speech one — and
   * the kind, where a model provider of the same vendor holds the same key (see `sharedKey`).
   */
  title: string
  /** The key as the host masked it, or `""` where none is set: the key field's placeholder. */
  mask: string
  /**
   * What the row draws: the mask where there is one, *Set* where the host can say no more, and
   * otherwise the address the bot holds — a provider set only by an address is one it holds.
   */
  line: string
  /**
   * The model provider whose key this one's is, where a voice's key lives in the same variable: one
   * credential serves both, so a key written here replaces that other one and a removal takes it from
   * both. Absent where the key is this provider's alone.
   */
  sharedWith?: string
  /** Whether this bot holds anything for the provider: a key, or an address of its own. */
  configured: boolean
  /**
   * The variable a key is written to, where the host names one (`OPENAI_API_KEY`). The screen's key
   * field is labelled with what it holds, and hints with this variable while it holds no key — the one
   * fact a reader may need to match against the host's own file — and with the mask once it does.
   */
  keyVariable?: string
  /**
   * The address field, where the host reads an address for this provider: the variable or the
   * `stt.<name>.base_url` path the value is written to — the hint an empty field carries — and what
   * the bot holds there. Absent where the provider dials an address of the host's own, and the screen
   * draws no field for it.
   */
  address?: { variable: string; value: string }
}

/** What a provider's two settings are called: the setting, not the variable it lives in. */
export const API_KEY_LABEL = "API key"
/** The address field's own name, on both screens that draw one. */
export const BASE_URL_LABEL = "Base URL"

/** What a key field says where the host holds no key and names no variable for one. */
export const KEY_HINT = "Paste the key"

/**
 * What a key field hints at: the mask the host made of the key it holds, or — where it holds none —
 * the variable the key is written to. Both screens read it here, so a provider's key field cannot hint
 * one thing on the profile and another on the Advanced page (ADR 0265).
 */
export function keyHint(
  mask: string | null | undefined,
  variable: string | null | undefined,
): string {
  return mask || variable || KEY_HINT
}

/** The prefix a target spells a kind with, so a slug and a provider's name can never be confused. */
const TARGET_SEPARATOR = ":"

/** The address one provider's settings are written to. */
export function targetOf(kind: ProviderKind, id: string): string {
  return `${kind}${TARGET_SEPARATOR}${id}`
}

/**
 * The provider a target names, or nothing where it names none: a target that carries no id, or a
 * kind this build doesn't know, is no address the section drew.
 */
export function readTarget(target: string): { kind: ProviderKind; id: string } | undefined {
  const cut = target.indexOf(TARGET_SEPARATOR)
  if (cut < 0) return undefined
  const kind = target.slice(0, cut)
  const id = target.slice(cut + TARGET_SEPARATOR.length)
  if (!id) return undefined
  if (kind !== "llm" && kind !== "stt") return undefined
  return { kind, id }
}

/**
 * Rows in name order: the section and the sheet read alphabetically rather than in whatever order the
 * host's catalog and its defaults happen to answer in, so a provider keeps its place when the host
 * reorders its own list. Compared with case and accents folded, so `z.ai` sits with its peers.
 */
function byName(rows: ProviderRow[]): ProviderRow[] {
  return [...rows].sort((one, other) =>
    one.title.localeCompare(other.title, undefined, { sensitivity: "base" }),
  )
}

/**
 * The model providers' rows: every provider the host's catalog lists, configured or not — the sheet
 * offers all of them, and the section keeps the ones this bot holds something for.
 *
 * An address field is drawn only where the host names a variable for one (`base_url_env`): a provider
 * with one address of its own has nothing for the form to write. A provider with an address set and
 * no key is configured all the same — a self-hosted gateway may need no key at all.
 */
export function llmRows(block: LlmProviders | undefined): ProviderRow[] {
  return byName(
    (block?.providers ?? []).map((provider) => ({
      target: targetOf("llm", provider.slug),
      kind: "llm" as const,
      title: provider.label,
      mask: provider.masked ?? "",
      line: provider.masked ?? provider.base_url.trim(),
      configured: Boolean(provider.masked) || Boolean(provider.base_url.trim()),
      ...(provider.env ? { keyVariable: provider.env } : {}),
      ...(provider.base_url_env
        ? { address: { variable: provider.base_url_env, value: provider.base_url } }
        : {}),
    })),
  )
}

/** What a row's value reads where the host can say a key is set and not what it is. */
export const SET = "Set"

/** The address a speech provider's field is hinted at: the path it is written to. */
export function sttAddressLabel(name: string): string {
  return `stt.${name}.base_url`
}

/**
 * The speech providers' rows: every provider the host declares settings for, `local` aside — it takes
 * no key and no address, so it is no provider a reader configures here.
 *
 * A provider is titled as the model providers' own catalog titles it, where that catalog names the
 * same vendor: `groq` and `Groq` are one provider read twice, and a sheet that spelled them two ways
 * would read as two. A voice the catalog doesn't know is titled from the host's own name, spelled the
 * way the speech pick spells it (`ElevenLabs`, not `elevenlabs`) — the row a reader presses to
 * configure a provider and the row that picks it are one provider, and one name. A voice whose key
 * lives in the same variable a model provider's does says which kind it is, since the two rows would
 * otherwise read as the same provider twice and one key would answer both.
 *
 * A provider is configured once it holds a key or an address of its own. A host too old to say what
 * that key is — one whose entries carry `key_set` and no mask — still counts as holding one, and its
 * row says *Set*: the word a row reads where its host can say a secret is there and nothing more.
 */
export function sttRows(providers: SttProvider[], llm?: LlmProviders): ProviderRow[] {
  const labelled = (name: string) =>
    llm?.providers.find((provider) => provider.slug === name)?.label ?? speechProviderLabel(name)
  // The variables the model providers' keys live in: a voice whose own key lives in one of those
  // holds the same credential, so its row says which kind it is and its screen says so too.
  const held = new Set((llm?.providers ?? []).map((provider) => provider.env).filter(Boolean))
  return byName(
    providers.map((provider) => {
      const vendor = labelled(provider.name)
      const sharedWith = provider.env !== undefined && held.has(provider.env) ? vendor : undefined
      const mask = provider.masked ?? (provider.keySet ? SET : "")
      return {
        target: targetOf("stt", provider.name),
        kind: "stt" as const,
        title: sharedWith ? `${vendor} (speech-to-text)` : vendor,
        mask,
        line: mask || provider.baseUrl?.trim() || "",
        configured:
          Boolean(provider.masked) || Boolean(provider.keySet) || Boolean(provider.baseUrl?.trim()),
        ...(provider.env ? { keyVariable: provider.env } : {}),
        ...(sharedWith ? { sharedWith } : {}),
        ...(provider.baseUrl !== undefined
          ? { address: { variable: sttAddressLabel(provider.name), value: provider.baseUrl } }
          : {}),
      }
    }),
  )
}

/** The rows a bot holds something for: what the section lists, and what the sheet ticks. */
export function configuredRows(rows: ProviderRow[]): ProviderRow[] {
  return rows.filter((row) => row.configured)
}

/**
 * The row a target names, out of both lists, or nothing where neither holds it: an address can be
 * reached by hand, and a provider the host no longer lists is no screen to draw.
 */
export function rowOf(
  llm: LlmProviders | undefined,
  stt: SttProvider[],
  target: string,
): ProviderRow | undefined {
  const named = readTarget(target)
  if (!named) return undefined
  const rows = named.kind === "llm" ? llmRows(llm) : sttRows(stt, llm)
  return rows.find((row) => row.target === target)
}
