/**
 * Canvas's grid as the reader laid it out, as records of the appearance document: which canvases
 * show as their widget and at which size, their order, and the cards made small. Each is one record
 * on its own clock, so arranging on one device and resizing on another both land.
 */
import { boardRecord } from "./canvas-board.ts"
import { orderRecord, smallCardsRecord } from "./canvas-order.ts"
import type { Doc, Entry } from "./merge.ts"

const RECORDS = {
  canvasBoard: boardRecord,
  canvasOrder: orderRecord,
  canvasSmallCards: smallCardsRecord,
} as const

/** This device's layout records, for the appearance document. */
export function canvasLayoutDoc(): Doc<unknown> {
  const doc: Doc<unknown> = {}
  for (const [id, record] of Object.entries(RECORDS)) {
    const entry = record.entry()
    if (entry) doc[id] = entry
  }
  return doc
}

/** Takes one record another device wrote, where it is a layout record. */
export function adoptCanvasLayout(id: string, entry: Entry<unknown>) {
  if (Object.hasOwn(RECORDS, id)) RECORDS[id as keyof typeof RECORDS].adopt(entry)
}
