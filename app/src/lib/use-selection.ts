/**
 * A list's selection, as one hook: the ids the reader picked, whether the mode is on, and the one way
 * it is put away.
 *
 * **A selection is a mode, not a mark.** It opens with a held finger or a Select press, it stays open
 * while rows are toggled — including when the last pick is dropped, so a reader who mistaps does not
 * leave the mode under their own thumb — and it closes on the way out, on the way back, or when a
 * verb is pressed and its batch let go. Each list keeps its own: a selection is of the rows in front
 * of the reader, so walking to another screen puts it away rather than following them.
 */
import { useCallback, useMemo, useState } from "react"

export interface Selection {
  /** The ids picked, in the order they were picked. */
  ids: string[]
  /** Whether the list is in selection mode. */
  picking: boolean
  /** Whether this row is one of the picks. */
  has: (id: string) => boolean
  /** Opens the mode, picking `id` where a held finger named one. */
  start: (id?: string) => void
  /** Picks the row or drops it. */
  toggle: (id: string) => void
  /** Leaves the mode and drops every pick. */
  clear: () => void
}

export function useSelection(): Selection {
  const [ids, setIds] = useState<readonly string[]>([])
  const [picking, setPicking] = useState(false)
  const held = useMemo(() => new Set(ids), [ids])
  const start = useCallback((id?: string) => {
    setPicking(true)
    if (id) setIds((picked) => (picked.includes(id) ? picked : [...picked, id]))
  }, [])
  const toggle = useCallback(
    (id: string) =>
      setIds((picked) =>
        picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id],
      ),
    [],
  )
  const clear = useCallback(() => {
    setIds([])
    setPicking(false)
  }, [])
  return {
    ids: ids as string[],
    picking,
    has: useCallback((id: string) => held.has(id), [held]),
    start,
    toggle,
    clear,
  }
}
