/**
 * What Places draws for a canvas added to it: its title and mark as this device last read them, per
 * bot. A canvas's list is read only while Canvas shows, so Places keeps its own copy and draws from it
 * on every screen. A canvas this device saw and a later read no longer had is gone, and kept marked
 * so; one it has never seen (made and added on another device since the last read) is not, and
 * draws with the frame until the bot's list is read again.
 */
import { useSyncExternalStore } from "react"

import { readLocal, writeLocal } from "@/lib/local"
import { canvasOfPlace, isCanvasPlace, type PlaceId } from "@/lib/place-order"

export interface PlaceCanvas {
  title: string
  mark?: string
  /** Seen in an earlier read and missing from a later one: deleted. */
  gone?: true
}

/** Per bot, its canvases by id, as last read. */
export type PlaceCanvases = Record<string, Record<string, PlaceCanvas>>

const KEY = "place-canvases"
const heard = new Set<() => void>()
let held: PlaceCanvases | undefined

function read(): PlaceCanvases {
  if (held) return held
  try {
    const raw = JSON.parse(readLocal(KEY) ?? "{}") as unknown
    held = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as PlaceCanvases) : {}
  } catch {
    held = {}
  }
  return held
}

/** One bot's canvases as just read. Unchanged, nothing is written. */
export function notePlaceCanvases(
  bot: string,
  canvases: readonly { id: string; title: string; mark?: string }[],
) {
  const was = read()
  const next: Record<string, PlaceCanvas> = {}
  for (const [id, c] of Object.entries(was[bot] ?? {})) next[id] = { ...c, gone: true }
  for (const c of canvases)
    next[c.id] = c.mark ? { title: c.title, mark: c.mark } : { title: c.title }
  if (JSON.stringify(was[bot]) === JSON.stringify(next)) return
  held = { ...was, [bot]: next }
  writeLocal(KEY, JSON.stringify(held))
  for (const f of heard) f()
}

export function usePlaceCanvases(): PlaceCanvases {
  return useSyncExternalStore(
    (f) => {
      heard.add(f)
      return () => heard.delete(f)
    },
    read,
    read,
  )
}

/** The canvas a place names, as last read; nothing where this device hasn't seen it yet. */
export function placeCanvas(known: PlaceCanvases, place: PlaceId): PlaceCanvas | undefined {
  if (!isCanvasPlace(place)) return
  const of = canvasOfPlace(place)
  return of ? known[of.bot]?.[of.id] : undefined
}

/**
 * The places a hub draws: a canvas whose bot is gone, or that a read of its bot's list no longer
 * had, is left out. `bots` is every bot the hub may show a canvas of.
 */
export function shownPlaces(
  order: readonly PlaceId[],
  known: PlaceCanvases,
  bots: readonly string[],
): PlaceId[] {
  return order.filter((place) => {
    if (!isCanvasPlace(place)) return true
    const of = canvasOfPlace(place)
    return Boolean(of && bots.includes(of.bot) && !known[of.bot]?.[of.id]?.gone)
  })
}

/** Each canvas in Places named by its title, as this device last read it, for a hub's lines. */
export function canvasLines(
  order: readonly PlaceId[],
  known: PlaceCanvases,
): Partial<Record<PlaceId, { name: string; line: string }>> {
  const lines: Partial<Record<PlaceId, { name: string; line: string }>> = {}
  for (const id of order)
    if (isCanvasPlace(id)) lines[id] = { name: placeCanvas(known, id)?.title ?? "Canvas", line: "" }
  return lines
}
