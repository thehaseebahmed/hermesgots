/**
 * What the page tells the phone's Bubble service, and what the bot picker says a bot hears with:
 * the one bot block mirrored to native storage, and the speech model line under a bot's name.
 * Import-free but for the host's route rule, so the unit tier pins both without a phone.
 */
import { localTakeLogBot, type LogBot } from "./dictation-log.ts"
import { faceOf } from "./face.ts"
import { pluginRoot } from "./host-url.ts"

/** What the host's `info` says about dictation: its bound on a Confirm and whether it leaves. */
export interface BubbleHostInfo {
  ready: boolean
  waitMs?: number
  cloud: boolean
  model?: string
  provider?: string
}

/** The bot the phone dictates with, as `BubblePlugin.configure` writes it. */
export interface BubbleBlock {
  profileId: string
  root: string
  apiKey: string
  name: string
  vocabulary: string[]
  /** The host's bound in ms, or `-1` where no host has been asked yet. */
  waitMs: number
  cloud: boolean
  face?: {
    hue: number
    tone: string
    lobes: number
    turn: number
    eyes: string
    finish: string
  }
  /**
   * Where a take the phone heard is logged, when that is not this bot: the sync server's default
   * profile. The block's own bot stays what it is — the coin over other apps, the name a notice
   * says, the host that hears a hosted take — so a local take's row lands on the one log every
   * device in the group reads without moving the coin (ADR 0288).
   */
  logRoot?: string
  logKey?: string
  logProfileId?: string
}

/** One bot's stored connection and face, as the block is built from it. */
export interface BubbleBot {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  vocabulary?: string[]
  face?: BubbleBlock["face"]
}

/** What the phone's block is mirrored on: the bot it dictates with, and the bots a log is chosen from. */
export interface MirrorBot {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  vocabulary?: string[]
  face?: unknown
}

/**
 * The key the block is mirrored on. The bot's own fields are most of it, but a take the phone heard is
 * logged to a bot chosen from every bot this device holds and the sync server it linked, so those are
 * the rest: a bot arriving from a sync, or a server linked while Gots was closed, moves a local take's
 * row without moving the coin, and the block has to be written again for the phone to know where the
 * row goes (ADR 0288).
 */
export function bubbleMirrorKey(
  bot: MirrorBot | undefined,
  bots: LogBot[],
  server: { url: string } | null | undefined,
): string {
  return [
    bot?.id ?? "",
    bot?.baseUrl ?? "",
    bot?.apiKey ?? "",
    (bot?.vocabulary ?? []).join(","),
    bot?.name ?? "",
    bot?.face ? JSON.stringify(bot.face) : "",
    localTakeLogBot(bots, server)?.id ?? "",
  ].join("\u0000")
}

/**
 * The block the phone holds. A bot with no address or key cannot hear a take, so the caller forgets
 * the block instead of writing a half one; `root` already carries the profile's own path. `log` is
 * the bot a take the phone heard is logged to, where that is not this one.
 */
export function bubbleBlock(
  bot: BubbleBot,
  info?: Partial<BubbleHostInfo>,
  log?: Pick<BubbleBot, "id" | "baseUrl" | "apiKey">,
): BubbleBlock {
  const waitMs = info?.waitMs && info.waitMs > 0 ? info.waitMs : -1
  return {
    profileId: bot.id,
    root: pluginRoot(bot.baseUrl),
    apiKey: bot.apiKey,
    name: bot.name,
    vocabulary: bot.vocabulary ?? [],
    waitMs,
    cloud: info?.cloud === true,
    face: faceOf(bot.face, bot.id),
    ...(log && log.id !== bot.id && hasBubbleHost(log)
      ? { logRoot: pluginRoot(log.baseUrl), logKey: log.apiKey, logProfileId: log.id }
      : {}),
  }
}

/** A bot can hear a take only when it has an address and a key. */
export function hasBubbleHost(bot: Pick<BubbleBot, "baseUrl" | "apiKey">): boolean {
  return Boolean(bot.apiKey && bot.baseUrl.trim())
}

/** What the host's `info` block says about its dictation, read forgivingly. */
export function dictationInfoOf(raw: unknown): BubbleHostInfo {
  const block = (raw ?? {}) as {
    dictation?: { ready?: unknown; wait_ms?: unknown; model?: unknown; provider?: unknown }
  }
  const dictation = block.dictation && typeof block.dictation === "object" ? block.dictation : {}
  const provider =
    dictation.provider && typeof dictation.provider === "object"
      ? (dictation.provider as { name?: unknown; cloud?: unknown })
      : {}
  const wait = typeof dictation.wait_ms === "number" ? dictation.wait_ms : undefined
  return {
    ready: dictation.ready === true,
    ...(wait && wait > 0 ? { waitMs: wait } : {}),
    cloud: provider.cloud === true,
    ...(typeof dictation.model === "string" && dictation.model ? { model: dictation.model } : {}),
    ...(typeof provider.name === "string" && provider.name ? { provider: provider.name } : {}),
  }
}

/** The field a cloud provider's model is held under: ElevenLabs spells it `model_id`. */
const MODEL_FIELD: Record<string, string> = { elevenlabs: "model_id" }

function providerModelKey(name: string) {
  return `stt.${name}.${MODEL_FIELD[name] ?? "model"}`
}

function scalar(map: unknown, key: string): string {
  if (!map || typeof map !== "object") return ""
  const value = (map as Record<string, unknown>)[key]
  return typeof value === "string" ? value.trim() : ""
}

/**
 * What a bot hears with, as the picker's line under its name: `provider/model` for a cloud
 * provider (its own pick when the host states one), `local/<model>` for a host's own model, and
 * "Dictation off" where no host speech settings answer a model at all.
 */
export function speechLineOf(raw: unknown): string {
  const answer = (raw ?? {}) as { speech?: unknown }
  const speech = (answer.speech ?? answer) as {
    model?: unknown
    provider?: { name?: unknown; cloud?: unknown }
    stt?: { values?: unknown; defaults?: unknown }
  } | null
  const model = typeof speech?.model === "string" ? speech.model.trim() : ""
  if (!model) return "Dictation off"
  const provider = speech?.provider
  const name = typeof provider?.name === "string" ? provider.name.trim() : ""
  if (provider?.cloud === true && name) {
    const key = providerModelKey(name)
    const picked = scalar(speech?.stt?.values, key) || scalar(speech?.stt?.defaults, key)
    return picked ? `${name}/${picked}` : name
  }
  return `local/${model}`
}

/** The line from a host's `info` dictation block, for a host whose `/speech` route it doesn't serve. */
export function speechLineFromInfo(info: BubbleHostInfo): string {
  if (!info.ready || !info.model) return "Dictation off"
  if (info.cloud && info.provider) return `${info.provider}/${info.model}`
  return `local/${info.model}`
}
