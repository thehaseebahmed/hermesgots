/** The default catalog also seeds devices without an existing saved arrangement. */
export const DEFAULT_PLACE_ORDER = [
  "chat",
  "canvas",
  "research",
  "meetings",
  "shelf",
  "threads",
  "projects",
  "code",
  "routines",
  "rooms",
  "market",
] as const

export type HubPlaceId = (typeof DEFAULT_PLACE_ORDER)[number]

/**
 * A canvas added to Places: `canvas:<bot>/<canvas id>`, so Lineup's Places can hold any bot's. It
 * stands in the order beside the destinations and is pinned, moved and put in More as they are.
 */
export type CanvasPlaceId = `canvas:${string}/${string}`
/** Anything Places can hold: a destination, or a canvas you added. */
export type PlaceId = HubPlaceId | CanvasPlaceId

/**
 * Lineup's own Places arrangement is filed under this name, beside each bot's. It is no bot id, so
 * the sync engine names it here rather than trusting a profile list that cannot hold it.
 */
export const LINEUP_ID = "lineup"

const KNOWN = new Set<string>(DEFAULT_PLACE_ORDER)
const CANVAS_PREFIX = "canvas:"
/** The most canvases one Places arrangement keeps, so a synced order stays small. */
export const MAX_PLACE_CANVASES = 12

export function canvasPlaceId(bot: string, id: string): CanvasPlaceId {
  return `${CANVAS_PREFIX}${encodeURIComponent(bot)}/${encodeURIComponent(id)}`
}

/** Whether an id names a canvas added to Places, well formed. */
export function isCanvasPlace(id: string): id is CanvasPlaceId {
  return canvasOfPlace(id as CanvasPlaceId) !== undefined
}

/** The bot and canvas a canvas place names, or nothing for a malformed one. */
export function canvasOfPlace(place: CanvasPlaceId): { bot: string; id: string } | undefined {
  if (typeof place !== "string" || !place.startsWith(CANVAS_PREFIX)) return
  const parts = place.slice(CANVAS_PREFIX.length).split("/")
  if (parts.length !== 2 || !parts[0] || !parts[1]) return
  try {
    return { bot: decodeURIComponent(parts[0]), id: decodeURIComponent(parts[1]) }
  } catch {
    return
  }
}

/** Whether an id names one of the places this build draws. */
export function isHubPlace(id: string): id is HubPlaceId {
  return KNOWN.has(id)
}

/**
 * The places' ids in the order a stored record names: every known id once, a canvas added to Places
 * once (the first `MAX_PLACE_CANVASES`), an unknown id dropped, and every place the record never
 * named added in the table's order after the ones it did name. A record that is absent or no list is
 * today's order, so a device without one draws the table's order. Nothing throws: this reads what an
 * account kept, and a bad value must not leave a nav empty.
 */
export function normalizePlaceOrder(value: unknown): PlaceId[] {
  const named: PlaceId[] = []
  const seen = new Set<string>()
  let canvases = 0
  if (Array.isArray(value)) {
    for (const id of value) {
      if (typeof id !== "string" || seen.has(id)) continue
      if (isHubPlace(id)) named.push(id)
      else if (isCanvasPlace(id) && canvases < MAX_PLACE_CANVASES) {
        named.push(id)
        canvases++
      } else continue
      seen.add(id)
    }
  }
  for (const id of DEFAULT_PLACE_ORDER) if (!seen.has(id)) named.push(id)
  return named
}

/** Whether this arrangement matches the default catalog order. */
export function isDefaultPlaceOrder(order: readonly PlaceId[]): boolean {
  const list = normalizePlaceOrder(order)
  return (
    list.length === DEFAULT_PLACE_ORDER.length &&
    list.every((id, at) => id === DEFAULT_PLACE_ORDER[at])
  )
}

/**
 * The order with a canvas added to Places or taken out. One added goes to the end of the order, the
 * foot of the sidebar, and the pins are left as they were: it is the reader's to move from there.
 * One taken out leaves the order and the pin count stands. With `MAX_PLACE_CANVASES` already in,
 * nothing is added and `full` says why, so a sync never drops one the reader kept.
 */
export function withCanvasPlace(
  order: readonly PlaceId[],
  pinCount: number,
  place: CanvasPlaceId,
  on: boolean,
): { order: PlaceId[]; pinCount: number; full?: true } {
  if (!on) return { order: order.filter((id) => id !== place), pinCount }
  if (order.includes(place)) return { order: [...order], pinCount }
  if (order.filter(isCanvasPlace).length >= MAX_PLACE_CANVASES)
    return { order: [...order], pinCount, full: true }
  return { order: [...order, place], pinCount }
}
