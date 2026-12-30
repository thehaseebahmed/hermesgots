/**
 * The **read point** of an item: the moment it has been read to, as the later of the two facts the
 * app keeps about a read — this device's **read mark** (the moment its own screen had the item
 * rendered here, `read-marks.ts`) and the account's **read status** (the moment it was read on any
 * device, `read-state.ts`, ADR 0188).
 *
 * A pulled status is never adopted into the marks, so the two stay different claims rather than one
 * store fed from the other, and a dot measures the later of them. That is what lets a marker clear on
 * a device that did not read the item, while a device offline since its own read still knows the
 * thread was rendered. An item read nowhere has no point at all, so nothing is ever behind it.
 *
 * The later-of-the-two rule itself is `readPointOf` in `session-work.ts` and stays there, because
 * that module is what a plain-node unit test imports: the rule has to be readable with no DOM, React
 * or store behind it, and this file is only the subscription a screen holds.
 */
import { useCallback, useMemo, useRef } from "react"

import { useReadMarks } from "@/lib/read-marks"
import { useReadState } from "@/lib/read-state"
import { readPointOf, type ReadPoint } from "@/lib/session-work"

function samePoints(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>) {
  const ids = Object.keys(a)
  if (ids.length !== Object.keys(b).length) return false
  return ids.every((id) => a[id] === b[id])
}

/**
 * `merged` until it answers differently: a store hands a fresh record on every write, and a screen
 * comparing by identity must not see a change in one that moved nothing.
 */
function useHeldRecord(
  merged: Record<string, number>,
  same: (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>) => boolean,
) {
  const held = useRef<Record<string, number>>({})
  return useMemo(() => {
    if (same(merged, held.current)) return held.current
    held.current = merged
    return merged
  }, [merged, same])
}

/**
 * The read points of any item, re-rendering whatever draws a dot when either fact moves — a screen
 * holding rows asks this once and looks each row up, rather than subscribing to one store and
 * missing the other.
 */
export function useReadPoint(): ReadPoint {
  const marks = useReadMarks()
  const status = useReadState()
  const merged = useMemo(() => {
    const points: Record<string, number> = {}
    for (const id of new Set([...Object.keys(marks), ...Object.keys(status)])) {
      const point = readPointOf(marks[id], status[id])
      if (point !== undefined) points[id] = point
    }
    return points
  }, [marks, status])
  const points = useHeldRecord(merged, samePoints)
  return useCallback<ReadPoint>((itemId) => points[itemId], [points])
}
