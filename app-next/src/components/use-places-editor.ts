import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import {
  MIN_QUICK_PLACES,
  QUICK_PLACES,
  moveNavigationPlace,
  pinNavigationPlace,
  unpinNavigationPlace,
} from "@/lib/places-navigation"
import { type PlaceId } from "./places"
import { tell } from "@/lib/tell"
import { play } from "@/lib/sounds"

type Drop = { id?: PlaceId; pinnedSlot?: boolean }
type Held = {
  id: PlaceId
  pointer: number
  x: number
  y: number
  active: boolean
  scroll: HTMLElement | null
  touch: boolean
  started: number
  scrolling: boolean
  lastY: number
}
export interface PlaceEditor {
  pinned: (id: PlaceId) => boolean
  canAddPin: boolean
  markGrip: (id: PlaceId, element: SVGSVGElement) => void
  begin: (id: PlaceId, e: PointerEvent<HTMLElement>) => void
  key: (id: PlaceId, e: KeyboardEvent<HTMLElement>) => void
  toggle: (id: PlaceId) => void
  dragging: PlaceId | null
  target: PlaceId | null
}

export const PLACE_WIGGLE_ANIMATION =
  "motion-safe:animate-[wiggle_0.3s_ease-in-out_infinite_alternate]"
export const PLACE_WIGGLE = `relative touch-none select-none cursor-grab active:cursor-grabbing ${PLACE_WIGGLE_ANIMATION}`

/** The old editor's two tones identify the pin groups without a divider. */
export function placeEditTone(pinned: boolean) {
  return pinned ? "bg-(--hub-soft) text-(--hub-fg)" : "bg-foreground/5"
}

function dropAt(x: number, y: number): Drop | undefined {
  const tile = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-edit-place], [data-edit-slot]")
  if (!tile) return
  const id = tile.dataset.editPlace as PlaceId | undefined
  return id ? { id } : { pinnedSlot: true }
}

/** One pointer/keyboard editor shared by the actual dock and sidebar rows. */
export function usePlacesEditor(
  enabled: boolean,
  order: readonly PlaceId[],
  count: number,
  onOrder: (next: PlaceId[], count: number) => void,
): PlaceEditor | undefined {
  const latest = useRef({ order, count, onOrder })
  useEffect(() => {
    latest.current = { order, count, onOrder }
  }, [order, count, onOrder])
  // Claim entrances on mounted SVGs, once per place per edit session. A place can
  // remount in the other list when its pin changes; its grip must stay still.
  const enteredGrips = useRef(new Set<PlaceId>())
  useEffect(() => {
    if (!enabled) enteredGrips.current.clear()
  }, [enabled])
  const held = useRef<Held | null>(null)
  const ignoreUntil = useRef(0)
  const [dragging, setDragging] = useState<PlaceId | null>(null)
  const [target, setTarget] = useState<PlaceId | null>(null)

  useEffect(() => {
    if (!enabled) return
    let scrollFrame = 0
    let pointer = { x: 0, y: 0 }
    const stopScroll = () => {
      if (scrollFrame) cancelAnimationFrame(scrollFrame)
      scrollFrame = 0
    }
    // A tall rail stays scrollable in edit mode: holding a dragged tile near its edge
    // reveals off-screen destinations without reducing the row size or adding a scrollbar.
    const scrollEdge = () => {
      scrollFrame = 0
      const box = held.current?.scroll
      if (!held.current?.active || !box) return
      const r = box.getBoundingClientRect()
      const edge = 36
      if (
        pointer.x >= r.left &&
        pointer.x <= r.right &&
        pointer.y >= r.top &&
        pointer.y <= r.bottom
      ) {
        const offset =
          pointer.y < r.top + edge
            ? -Math.ceil((r.top + edge - pointer.y) / 4)
            : pointer.y > r.bottom - edge
              ? Math.ceil((pointer.y - r.bottom + edge) / 4)
              : 0
        if (offset) {
          box.scrollTop += offset
          setTarget(dropAt(pointer.x, pointer.y)?.id ?? null)
        }
      }
      scrollFrame = requestAnimationFrame(scrollEdge)
    }
    const move = (e: globalThis.PointerEvent) => {
      const drag = held.current
      if (!drag || drag.pointer !== e.pointerId) return
      // A quick vertical swipe on a touch rail scrolls, while a brief hold then
      // movement reorders the tile. Otherwise the drag targets cover nearly all
      // of the narrow scrollable rail, making Reset/Done difficult to reach.
      if (drag.scrolling) {
        if (e.cancelable) e.preventDefault()
        if (drag.scroll) drag.scroll.scrollTop += drag.lastY - e.clientY
        drag.lastY = e.clientY
        return
      }
      const dx = e.clientX - drag.x
      const dy = e.clientY - drag.y
      if (!drag.active && Math.hypot(dx, dy) < 8) return
      if (
        !drag.active &&
        drag.scroll &&
        drag.touch &&
        performance.now() - drag.started < 180 &&
        Math.abs(dy) > Math.abs(dx)
      ) {
        drag.scrolling = true
        drag.lastY = e.clientY
        drag.scroll.scrollTop -= dy
        if (e.cancelable) e.preventDefault()
        return
      }
      if (!drag.active) {
        drag.active = true
        setDragging(drag.id)
        play("lift")
      }
      if (e.cancelable) e.preventDefault()
      pointer = { x: e.clientX, y: e.clientY }
      if (drag.scroll && !scrollFrame) scrollFrame = requestAnimationFrame(scrollEdge)
      setTarget(dropAt(e.clientX, e.clientY)?.id ?? null)
    }
    const finish = (e: globalThis.PointerEvent) => {
      const drag = held.current
      if (!drag || drag.pointer !== e.pointerId) return
      held.current = null
      stopScroll()
      if (drag.scrolling) {
        ignoreUntil.current = performance.now() + 350
        return
      }
      if (!drag.active) return
      ignoreUntil.current = performance.now() + 350
      setDragging(null)
      setTarget(null)
      if (e.type === "pointercancel") return
      const drop = dropAt(e.clientX, e.clientY)
      if (!drop || drop.id === drag.id) return
      const state = latest.current
      const from = state.order.indexOf(drag.id)
      const to = drop.id ? state.order.indexOf(drop.id) : state.count
      if (from < 0 || to < 0) return
      const sourcePinned = from < state.count
      const targetPinned = drop.pinnedSlot || to < state.count
      let next = [...state.order]
      let nextCount = state.count
      if (!sourcePinned && targetPinned) {
        const pinned = pinNavigationPlace(next, drag.id, nextCount)
        next = pinned.order
        nextCount = pinned.pinCount
        if (drop.id) next = moveNavigationPlace(next, drag.id, Math.min(to, nextCount - 1))
      } else if (sourcePinned && !targetPinned) {
        if (nextCount === MIN_QUICK_PLACES) {
          tell.error("Keep at least two pinned places.", "warning")
          return
        }
        const unpinned = unpinNavigationPlace(next, drag.id, nextCount)
        next = unpinned.order
        nextCount = unpinned.pinCount
        if (drop.id)
          next = moveNavigationPlace(next, drag.id, Math.max(nextCount, next.indexOf(drop.id)))
      } else if (!drop.pinnedSlot) {
        next = moveNavigationPlace(next, drag.id, to)
      }
      state.onOrder(next, nextCount)
      play("drop")
    }
    document.addEventListener("pointermove", move, { capture: true, passive: false })
    document.addEventListener("pointerup", finish, true)
    document.addEventListener("pointercancel", finish, true)
    return () => {
      stopScroll()
      document.removeEventListener("pointermove", move, true)
      document.removeEventListener("pointerup", finish, true)
      document.removeEventListener("pointercancel", finish, true)
      held.current = null
      setDragging(null)
      setTarget(null)
    }
  }, [enabled])

  if (!enabled) return undefined
  return {
    pinned: (id) => order.indexOf(id) < count,
    canAddPin: count < QUICK_PLACES,
    markGrip(id, element) {
      if (enteredGrips.current.has(id)) return
      enteredGrips.current.add(id)
      element.setAttribute("data-grip-enter", "")
    },
    dragging,
    target,
    begin(id, e) {
      if (e.button !== 0 || !e.isPrimary) return
      held.current = {
        id,
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        active: false,
        scroll: e.currentTarget.closest<HTMLElement>("[data-places-scroll]"),
        touch: e.pointerType === "touch",
        started: performance.now(),
        scrolling: false,
        lastY: e.clientY,
      }
    },
    key(id, e) {
      const delta =
        e.key === "ArrowUp" || e.key === "ArrowLeft"
          ? -1
          : e.key === "ArrowDown" || e.key === "ArrowRight"
            ? 1
            : 0
      if (!delta) return
      e.preventDefault()
      const from = order.indexOf(id)
      const next = moveNavigationPlace(order, id, from + delta)
      onOrder(next, count)
      requestAnimationFrame(() => {
        const tile = document.querySelector<HTMLElement>(`[data-edit-place="${id}"]`)
        tile?.focus({ preventScroll: true })
        if (tile?.closest("[data-places-scroll]")) tile.scrollIntoView?.({ block: "nearest" })
      })
    },
    toggle(id) {
      if (performance.now() < ignoreUntil.current) return
      const pinned = order.indexOf(id) < count
      if (pinned && count === MIN_QUICK_PLACES) {
        tell.error("Keep at least two pinned places.", "warning")
        return
      }
      const next = pinned
        ? unpinNavigationPlace(order, id, count)
        : pinNavigationPlace(order, id, count)
      onOrder(next.order, next.pinCount)
      requestAnimationFrame(() => {
        const tile = document.querySelector<HTMLElement>(`[data-edit-place="${id}"]`)
        tile?.focus({ preventScroll: true })
        if (tile?.closest("[data-places-scroll]")) tile.scrollIntoView?.({ block: "nearest" })
      })
    },
  }
}
