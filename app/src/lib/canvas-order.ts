/**
 * The order you arranged Canvas's grid in, as `bot/id` keys, and the cards you made small. Kept on
 * this device and synced with the appearance document, like which canvases show as their widget, so
 * every device draws the grid the same. A canvas you haven't placed yet stands before the ones you
 * have, newest first, so a new one is seen.
 */
import { localRecord } from "./local-record.ts"

const strings = (raw: unknown) =>
  Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string") : []

export const orderRecord = localRecord<string[]>({ key: "canvas-order", parse: strings })

export function setCanvasOrder(change: (was: string[]) => string[]) {
  orderRecord.set((was) => {
    const next = change(was)
    return String(next) === String(was) ? was : next
  })
}

export const useCanvasOrder = (): string[] => orderRecord.use()

/**
 * The canvases whose card stands at 2×2 rather than 4×2, by `bot/id` key. A card left out is 4×2, so
 * a device that never made one small keeps nothing.
 */
export const smallCardsRecord = localRecord<string[]>({ key: "canvas-small-cards", parse: strings })

export const useSmallCards = (): string[] => smallCardsRecord.use()

/** Makes one canvas's card small or puts it back to 4×2. */
export function setCardSmall(key: string, small: boolean) {
  smallCardsRecord.set((was) =>
    was.includes(key) === small ? was : small ? [...was, key] : was.filter((k) => k !== key),
  )
}

export const orderKey = (c: { bot: string; id: string }) => `${c.bot}/${c.id}`

/** The canvases in your order: the ones not placed yet first, as they came, then the placed. */
export function inOrder<T extends { bot: string; id: string }>(all: T[], order: string[]): T[] {
  const at = new Map(order.map((k, i) => [k, i]))
  return all
    .map((c, i) => ({ c, i, o: at.get(orderKey(c)) ?? -1 }))
    .sort((a, b) => a.o - b.o || a.i - b.i)
    .map((x) => x.c)
}

/**
 * The order with `from` moved to where `to` stands, among the keys on screen in the order they
 * show: after it when it was dragged forward, before it when dragged back. Keys not on screen (a
 * filter hides them) keep their places after the ones that are.
 */
export function moveIn(order: string[], shown: string[], from: string, to: string): string[] {
  const forward = shown.indexOf(from) < shown.indexOf(to)
  const next = shown.filter((k) => k !== from)
  next.splice(next.indexOf(to) + (forward ? 1 : 0), 0, from)
  return [...next, ...order.filter((k) => !shown.includes(k))]
}

/**
 * The order with a key put first, as pinning a canvas does. Every canvas on screen is placed too,
 * in the order it shows, since an unplaced one would otherwise stand before the one put first.
 */
export const toFront = (order: string[], shown: string[], key: string) => [
  key,
  ...shown.filter((k) => k !== key),
  ...order.filter((k) => k !== key && !shown.includes(k)),
]
