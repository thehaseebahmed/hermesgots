/** App settings in the existing sync group's document. Per-bot Places Bar preferences:
 * The order and pin count share a clock so they cannot come from different edits. Lineup's own
 * arrangement is exported beside each bot's, so the sidebar's order follows the reader's devices. */
import { db } from "@/lib/db"
import { getSettings, type DeviceSettings } from "@/lib/device-settings"
import type { DocTransport } from "./doc-transport"
import { mergeDocs, type Doc, type Entry } from "./merge"
import { normalizePlaceOrder, LINEUP_ID, type PlaceId } from "./place-order"
import { normalizePinCount } from "./places-navigation"
import { plaintextCodec, syncDocument } from "./sync-engine"
import {
  adoptTalkOnboarding,
  exportTalkOnboarding,
  TALK_ONBOARDING_KEY,
} from "./talk-onboarding-state"

const PLACE_ORDER_PREFIX = "places:"
type Arrangement = { order: PlaceId[]; pinCount: number }

export function localEntry(
  settings: DeviceSettings,
  id: string,
  group?: string,
): Entry<Arrangement> | undefined {
  const owner = settings.botPlaceOrderGroups?.[id]
  if (group && owner && owner !== group) return
  const hasOwnOrder = Object.hasOwn(settings.botPlaceOrders ?? {}, id)
  const hasOwnCount = Object.hasOwn(settings.botPlacePinCounts ?? {}, id)
  const legacy =
    !group || !settings.placeOrderMigrationGroup || settings.placeOrderMigrationGroup === group
      ? settings.placeOrder
      : undefined
  if (!hasOwnOrder && !hasOwnCount && !legacy) return
  return {
    // Older builds never recorded the edit time. Migrate rather than stamping the
    // old value with today's clock; any already-synced real edit wins.
    at: settings.botPlaceOrderClocks?.[id] ?? 1,
    value: {
      order: normalizePlaceOrder(hasOwnOrder ? settings.botPlaceOrders?.[id] : legacy),
      pinCount: normalizePinCount(settings.botPlacePinCounts?.[id]),
    },
  }
}

async function localDocument(
  group: string | undefined,
  stillLinked: () => boolean,
): Promise<Doc<unknown>> {
  return db.transaction("rw", db.settings, db.profiles, async () => {
    if (!stillLinked()) return {}
    const [settings, ids] = await Promise.all([
      getSettings(),
      db.profiles.toCollection().primaryKeys(),
    ])
    const doc: Doc<unknown> = {}
    const onboarding = await exportTalkOnboarding(group)
    if (onboarding) doc[TALK_ONBOARDING_KEY] = onboarding
    const groups = { ...settings.botPlaceOrderGroups }
    let changed = false
    // Lineup's own arrangement is filed under a name no profile carries, so it is named here.
    for (const id of ids.includes(LINEUP_ID) ? ids : [LINEUP_ID, ...ids]) {
      const entry = localEntry(settings, id, group)
      if (!entry) continue
      doc[PLACE_ORDER_PREFIX + id] = entry
      if (
        group &&
        !groups[id] &&
        (settings.botPlaceOrders?.[id] || Object.hasOwn(settings.botPlacePinCounts ?? {}, id))
      ) {
        groups[id] = group
        changed = true
      }
    }
    const migrationGroup =
      settings.placeOrderMigrationGroup ?? (settings.placeOrder ? group : undefined)
    if (changed || migrationGroup !== settings.placeOrderMigrationGroup)
      await db.settings.put({
        key: "device",
        value: {
          ...settings,
          botPlaceOrderGroups: groups,
          placeOrderMigrationGroup: migrationGroup,
        },
      })
    return doc
  })
}

function readEntry(entry: Entry<unknown>): Entry<Arrangement> | undefined {
  if (
    entry.deleted ||
    !Number.isFinite(entry.at) ||
    entry.at <= 0 ||
    !entry.value ||
    typeof entry.value !== "object"
  )
    return
  const value = entry.value as Record<string, unknown>
  if (
    !Array.isArray(value.order) ||
    !value.order.every((id) => typeof id === "string") ||
    typeof value.pinCount !== "number" ||
    !Number.isInteger(value.pinCount)
  )
    return
  return {
    at: entry.at,
    value: {
      order: normalizePlaceOrder(value.order),
      pinCount: normalizePinCount(value.pinCount),
    },
  }
}

export async function syncAppSettings(
  transport: DocTransport,
  stillLinked = () => true,
  group?: string,
) {
  await syncDocument<unknown>(
    transport,
    plaintextCodec,
    "settings",
    async () => (stillLinked() ? localDocument(group, stillLinked) : {}),
    async (pull) => {
      if (!stillLinked()) return
      await db.transaction("rw", db.settings, async () => {
        if (!stillLinked()) return
        const settings = await getSettings()
        const orders = { ...settings.botPlaceOrders }
        const counts = { ...settings.botPlacePinCounts }
        const clocks = { ...settings.botPlaceOrderClocks }
        const groups = { ...settings.botPlaceOrderGroups }
        let changed = false
        for (const [key, raw] of pull) {
          if (key === TALK_ONBOARDING_KEY) {
            await adoptTalkOnboarding(raw, group)
            continue
          }
          if (!key.startsWith(PLACE_ORDER_PREFIX)) continue
          const id = key.slice(PLACE_ORDER_PREFIX.length)
          if (!id || id === "__proto__" || id === "constructor" || id === "prototype") continue
          const entry = readEntry(raw)
          if (!entry?.value) continue
          // The user may have edited again while the network request was running.
          const prior = localEntry(settings, id, group)
          if (prior && !mergeDocs({ [key]: entry }, { [key]: prior }).pull.length) continue
          orders[id] = entry.value.order
          counts[id] = entry.value.pinCount
          clocks[id] = entry.at
          if (group) groups[id] = group
          changed = true
        }
        if (changed)
          await db.settings.put({
            key: "device",
            value: {
              ...settings,
              botPlaceOrders: orders,
              botPlacePinCounts: counts,
              botPlaceOrderClocks: clocks,
              botPlaceOrderGroups: groups,
            },
          })
      })
    },
  )
}
