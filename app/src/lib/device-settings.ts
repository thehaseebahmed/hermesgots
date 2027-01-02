/**
 * This device's own settings: how it is notified and what it asked for. Local only, the fields
 * of `Settings` in `db.ts`, and one row of the settings table, written in
 * one transaction so two writers never undo each other's field.
 */
import { db, type Profile } from "@/lib/db"
import { normalizePlaceOrder, type PlaceId } from "@/lib/place-order"
import { normalizePinCount } from "@/lib/places-navigation"
import { readSyncServer } from "@/lib/link-host"
import type { SmartEngineId } from "@/lib/local-model"

export interface DeviceSettings {
  /** This browser's Web Push identity: a device id and the VAPID key pair made for it. */
  push?: { device: string; vapidKey: string; vapidPublic: string; on: boolean }
  /** The Android app's push identity: Firebase gives the token, this is its device id. */
  fcm?: { device: string; on: boolean; trying?: boolean }
  /** How the Android app is notified where the user picked; unset is the build's default. */
  pushTransport?: "firebase" | "ntfy"
  /** Whether this phone is notified over ntfy; the target is each bot's own, held by its host. */
  ntfyOn?: boolean
  /** Bots, by connection key, whose host missed this phone leaving ntfy: told again on each sync. */
  ntfyLeaving?: string[]
  /** Which categories of push this device wants; unset ones follow `PUSH_CATEGORIES`. */
  pushCategories?: Partial<Record<string, boolean>>
  /** The Meetings experiment, whose pushes are reachable only while it is on. */
  meetings?: boolean
  /** Developer settings on this device, off until five quick taps on the Settings version (ADR 0279). */
  developer?: boolean
  /** Developer › Labs › Workflows: automations in Routines, off by default while it is an experiment. */
  workflows?: boolean
  /** Developer › Dictation › Smart Cleanup: off by default (ADR 0279). */
  smartCleanup?: boolean
  /** Developer › Dictation › Smart model: which model stands behind Smart on a phone; Muesli Cleanup when unset. */
  smartEngine?: SmartEngineId
  /** Developer › Composer › Model selector: off by default (ADR 0299). */
  composerModelPicker?: boolean
  /** Developer › External agents › OpenAI & Anthropic agents: off by default (ADR 0298). */
  openaiAnthropicAgents?: boolean
  /** Developer › Browser › Kimi WebBridge: off by default (ADR 0306). */
  kimiWebBridge?: boolean
  /**
   * A dictation model chosen before it was downloaded: the transcription model to select, and
   * whether Smart cleanup is to be turned on, once its download lands (`use-local-models.ts`).
   */
  pendingModel?: string
  pendingSmart?: boolean
  /** The bot this phone's Bubble dictates with; never synced, and never moved by a chat. */
  bubbleProfileId?: string
  /**
   * Former device-wide place order, retained only to seed bots without their own arrangement.
   * Migrates to a per-bot synced preference; never exports the global fallback itself.
   */
  placeOrder?: PlaceId[]
  /** Local cache of synced per-bot navigation. The old arrangement seeds new overrides. */
  botPlaceOrders?: Record<string, PlaceId[]>
  /** Local cache of each bot's synced pinned count. Existing arrangements default to four. */
  botPlacePinCounts?: Record<string, number>
  /** Last edit clock per bot, shared by its synced order and pinned count. */
  botPlaceOrderClocks?: Record<string, number>
  /** Groups that own each cached arrangement; unbound legacy/local edits migrate once. */
  botPlaceOrderGroups?: Record<string, string | null>
  /** Group that received the legacy device-wide fallback. */
  placeOrderMigrationGroup?: string
  /** Whether More is expanded on this device’s tablet rail or desktop sidebar. */
  widePlacesMoreOpen?: boolean
  /** Whether Today's idle and done threads are unfolded in this device's sidebar. */
  todayUnfolded?: boolean
}

/** The Bubble's own bot: this phone's pick while it is here and on, else the first bot that can hear. */
export async function getBubbleProfile(): Promise<Profile | undefined> {
  const { bubbleProfileId } = await getSettings()
  if (bubbleProfileId) {
    const bot = await db.profiles.get(bubbleProfileId)
    if (bot && !bot.disabled && bot.baseUrl.trim() && bot.apiKey) return bot
  }
  const bots = await db.profiles.toArray()
  return bots
    .filter((bot) => !bot.disabled && bot.baseUrl.trim() && bot.apiKey)
    .sort((a, b) => a.createdAt - b.createdAt)[0]
}

/** Picks the Bubble's bot on this phone. Chat navigation never writes this. */
export async function setBubbleProfile(id: string) {
  await saveSettings({ bubbleProfileId: id })
}

/** Pins the bot the Bubble resolved so a later first choice cannot carry it away. */
export async function pinBubbleProfile(id: string) {
  if (!(await getSettings()).bubbleProfileId) await setBubbleProfile(id)
}

const KEY = "device"

export async function getSettings(): Promise<DeviceSettings> {
  return ((await db.settings.get(KEY))?.value as DeviceSettings | undefined) ?? {}
}

/** Writes part of this device's settings; a write that changes nothing writes nothing. */
export async function saveSettings(patch: Partial<DeviceSettings>) {
  await db.transaction("rw", db.settings, async () => {
    const stored = ((await db.settings.get(KEY))?.value as DeviceSettings | undefined) ?? {}
    const changed = (Object.keys(patch) as (keyof DeviceSettings)[]).some(
      (key) => JSON.stringify(stored[key]) !== JSON.stringify(patch[key]),
    )
    if (changed) await db.settings.put({ key: KEY, value: { ...stored, ...patch } })
  })
}

/** A pin on one bot never overwrites another bot's order, even across tabs. */
export async function saveBotPlaceOrder(
  botId: string,
  order: readonly PlaceId[],
  pinCount: number,
) {
  return db.transaction("rw", db.settings, async () => {
    const stored = await getSettings()
    const previous = stored.botPlaceOrders ?? {}
    const next = normalizePlaceOrder(order)
    const group = readSyncServer()?.group ?? null
    const counts = stored.botPlacePinCounts ?? {}
    const count = normalizePinCount(pinCount)
    if (
      JSON.stringify(previous[botId]) === JSON.stringify(next) &&
      normalizePinCount(counts[botId]) === count &&
      (stored.botPlaceOrderGroups?.[botId] ?? null) === group
    )
      return stored.botPlaceOrderClocks?.[botId] ?? 1
    const clock = Math.max(Date.now(), (stored.botPlaceOrderClocks?.[botId] ?? 0) + 1)
    await db.settings.put({
      key: KEY,
      value: {
        ...stored,
        botPlaceOrders: { ...previous, [botId]: next },
        botPlacePinCounts: { ...counts, [botId]: count },
        botPlaceOrderGroups: { ...stored.botPlaceOrderGroups, [botId]: group },
        botPlaceOrderClocks: {
          ...stored.botPlaceOrderClocks,
          [botId]: clock,
        },
      },
    })
    return clock
  })
}
