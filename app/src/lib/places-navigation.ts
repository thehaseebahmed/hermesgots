/** The default and maximum number of pinned shortcuts before More. */
export const QUICK_PLACES = 4
export const MIN_QUICK_PLACES = 2

export function normalizePinCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value)
    ? Math.max(MIN_QUICK_PLACES, Math.min(QUICK_PLACES, value))
    : QUICK_PLACES
}

/** Split an ordered catalog at the selected pin count. The default shows all five destinations
 * when they fit without More; an explicitly shorter pin count is always respected. */
export function splitPlaces<T>(order: readonly T[], pinCount = QUICK_PLACES) {
  const count = normalizePinCount(pinCount)
  const hasMore = order.length > (count === QUICK_PLACES ? count + 1 : count)
  const quick = hasMore ? order.slice(0, count) : [...order]
  return { quick, more: hasMore ? order.slice(count) : [] }
}

/** More surfaces places needing attention without changing the saved order. */
export function sortByAttention<T extends string>(
  ids: readonly T[],
  lines: Partial<Record<T, { tone?: string; dot?: boolean }>>,
): T[] {
  const rank = (id: T) => {
    const line = lines[id]
    return line?.tone === "danger" ? 0 : line?.tone === "info" || line?.dot ? 1 : 2
  }
  return [...ids].sort((a, b) => rank(a) - rank(b))
}

/** Move a place in a single ordered list, including any future place. Unavailable places never
 * enter the displayed navigation; callers retain the full saved catalog independently. */
export function moveNavigationPlace<T>(order: readonly T[], id: T, at: number): T[] {
  const result = [...order]
  const from = result.indexOf(id)
  if (from < 0) return result
  result.splice(from, 1)
  result.splice(Math.max(0, Math.min(at, result.length)), 0, id)
  return result
}

/** Add a pin until four; at capacity the new pin replaces the last shortcut. */
export function pinNavigationPlace<T>(order: readonly T[], id: T, pinCount = QUICK_PLACES) {
  const count = normalizePinCount(pinCount)
  const index = order.indexOf(id)
  if (index < count) return { order: [...order], pinCount: count }
  return {
    order: moveNavigationPlace(order, id, Math.min(count, QUICK_PLACES - 1)),
    pinCount: Math.min(count + 1, QUICK_PLACES),
  }
}

/** Move a pin into More without replacing it. At least two pins must remain. */
export function unpinNavigationPlace<T>(order: readonly T[], id: T, pinCount = QUICK_PLACES) {
  const count = normalizePinCount(pinCount)
  const index = order.indexOf(id)
  if (count <= MIN_QUICK_PLACES || index < 0 || index >= count)
    return { order: [...order], pinCount: count }
  return { order: moveNavigationPlace(order, id, count - 1), pinCount: count - 1 }
}

/** An attention-promoted overflow is a view, not a preference. A pinned-only edit
 * must not persist the transient display order of the untouched overflow. */
export function orderAfterPlaceEdit<T>(
  savedOrder: readonly T[],
  visibleOrder: readonly T[],
  nextOrder: readonly T[],
  currentCount: number,
  nextCount: number,
): T[] {
  const before = splitPlaces(visibleOrder, currentCount)
  const after = splitPlaces(nextOrder, nextCount)
  // Compare only places that remain in More. Pinning, unpinning, and a
  // cross-boundary swap can add/remove members without reordering those
  // untouched places. Rebuild them in saved order, then insert newcomers
  // at their chosen overflow positions.
  const beforeCommon = before.more.filter((id) => after.more.includes(id))
  const afterCommon = after.more.filter((id) => before.more.includes(id))
  if (beforeCommon.every((id, i) => id === afterCommon[i])) {
    const overflow = savedOrder.filter((id) => afterCommon.includes(id))
    after.more.forEach((id, index) => {
      if (!before.more.includes(id)) overflow.splice(index, 0, id)
    })
    return [...after.quick, ...overflow]
  }
  return [...nextOrder]
}
