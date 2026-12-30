import { useRef, useState } from "react"

import { DEFAULT_PLACE_ORDER, isDefaultPlaceOrder, type PlaceId } from "@/lib/place-order"
import {
  splitPlaces,
  normalizePinCount,
  QUICK_PLACES,
  sortByAttention,
  orderAfterPlaceEdit,
} from "@/lib/places-navigation"
import { useAnchoredClose } from "@/lib/anchor-place"
import type { PlaceLine } from "./menu-data"
import { SideMoreSection, PlacesDock, PhonePlacesRow, RailMoreToggle } from "./places-navigation"
import { usePlacesEditor } from "./use-places-editor"
import { useDevice } from "./responsive"

type Mode = "more" | "edit"

/** All hub surfaces use the shipping Places controls; Storybook omits persistence. */
export function usePlacesChrome({
  current,
  lines,
  order: stored,
  onOrder,
  pinCount: storedCount,
  wideMoreOpen,
  onWideMoreOpen,
  onGo,
  scope,
  initial,
  noRow,
}: {
  current: PlaceId | null
  lines: Partial<Record<PlaceId, PlaceLine>>
  order?: readonly PlaceId[]
  onOrder?: (next: PlaceId[], pinCount: number) => void
  pinCount?: number
  wideMoreOpen?: boolean
  onWideMoreOpen?: (open: boolean) => void
  onGo?: (next: PlaceId) => void
  scope: string
  initial?: Mode
  noRow?: boolean
}) {
  const device = useDevice()
  const key = `${device}:${scope}`
  const [sample, setSample] = useState<{ order: readonly PlaceId[]; pinCount: number }>({
    order: DEFAULT_PLACE_ORDER,
    pinCount: QUICK_PLACES,
  })
  const savedOrder = stored ?? sample.order
  const savedCount = normalizePinCount(storedCount ?? sample.pinCount)
  const save =
    onOrder ?? ((next: PlaceId[], count: number) => setSample({ order: next, pinCount: count }))
  const [panel, setPanel] = useState<{ key: string; mode: Mode } | undefined>(
    initial ? { key, mode: initial } : undefined,
  )
  const localMode = panel?.key === key ? panel.mode : undefined
  const persistentWide = device !== "phone" && wideMoreOpen !== undefined && !!onWideMoreOpen
  const mode =
    localMode === "edit" || !persistentWide ? localMode : wideMoreOpen ? "more" : undefined
  const editing = mode === "edit"
  const [draft, setDraft] = useState<{ key: string; order: PlaceId[]; pinCount: number }>()
  const saved = splitPlaces(savedOrder, savedCount)
  const order = editing
    ? draft?.key === key
      ? draft.order
      : [...saved.quick, ...sortByAttention(saved.more, lines)]
    : savedOrder
  const pinCount = editing && draft?.key === key ? draft.pinCount : savedCount
  const { quick, more } = splitPlaces(order, pinCount)
  const write = (next: PlaceId[], count: number, reset = false) => {
    setDraft({ key, order: next, pinCount: count })
    save(reset ? next : orderAfterPlaceEdit(savedOrder, order, next, pinCount, count), count)
  }
  const editor = usePlacesEditor(editing, order, pinCount, write)
  const show = (next: Mode) => {
    if (next === "more" && persistentWide) {
      setPanel(undefined)
      onWideMoreOpen?.(true)
      return
    }
    if (next === "edit")
      setDraft({
        key,
        order: [...saved.quick, ...sortByAttention(saved.more, lines)],
        pinCount: savedCount,
      })
    setPanel({ key, mode: next })
  }
  const moreButton = useRef<HTMLButtonElement>(null)
  const railSurface = useRef<HTMLDivElement>(null)
  const editButtonRef = useRef<HTMLButtonElement>(null)
  const dockSurface = useRef<HTMLElement>(null)
  const close = (restoreFocus = false) => {
    setPanel(undefined)
    if (persistentWide) onWideMoreOpen?.(false)
    if (restoreFocus && device !== "desktop") {
      requestAnimationFrame(() => moreButton.current?.focus({ preventScroll: true }))
    }
  }
  useAnchoredClose(railSurface, moreButton, () => close(), {
    enabled: device === "tablet" && mode === "more",
    additionalInside: editButtonRef,
    onEscape: () => moreButton.current?.focus({ preventScroll: true }),
  })
  const go = (next: PlaceId) => {
    if (device === "phone") close()
    onGo?.(next)
  }
  const toggle = () => (mode ? close() : show("more"))
  const finishEdit = () => {
    // Editing expands all places temporarily. Done returns to the saved wide browsing state.
    if (persistentWide) setPanel(undefined)
    else close()
  }
  const reset = () => write([...DEFAULT_PLACE_ORDER], QUICK_PLACES, true)
  const canReset = !isDefaultPlaceOrder(savedOrder) || savedCount !== QUICK_PLACES
  const phoneOpen = device === "phone" && !noRow && mode !== undefined
  const panelContent = phoneOpen ? (
    <PhonePlacesRow
      order={order}
      pinCount={pinCount}
      current={current}
      lines={lines}
      trigger={moreButton}
      dockSurface={dockSurface}
      editor={editor}
      onEdit={() => show("edit")}
      onGo={go}
      onReset={reset}
      canReset={canReset}
      onClose={() => close(true)}
    />
  ) : null
  const overflow =
    device === "desktop" ? (
      <SideMoreSection
        order={order}
        pinCount={pinCount}
        current={current}
        lines={lines}
        open={mode !== undefined}
        editor={editor}
        onToggle={toggle}
        onGo={go}
      />
    ) : device === "tablet" ? (
      <RailMoreToggle
        order={order}
        pinCount={pinCount}
        current={current}
        lines={lines}
        open={mode !== undefined}
        editing={editing}
        onReset={reset}
        canReset={canReset}
        onToggle={toggle}
        trigger={moreButton}
      />
    ) : undefined
  return {
    close,
    phoneOpen,
    dock: !noRow ? (
      <div className="relative">
        <PlacesDock
          order={order}
          pinCount={pinCount}
          current={current}
          lines={lines}
          onGo={go}
          onMore={toggle}
          moreOpen={phoneOpen}
          moreRef={moreButton}
          dockSurface={dockSurface}
          editor={editor}
        />
      </div>
    ) : null,
    pushPanel: panelContent,
    list: {
      current: current ?? undefined,
      places: quick,
      editor,
      railMoreOpen: device === "tablet" && mode !== undefined,
      railMorePlaces:
        device === "tablet"
          ? mode !== undefined
            ? editing
              ? more
              : sortByAttention(more, lines)
            : more.filter((id) => id === current)
          : undefined,
      railSurface,
      editButtonRef,
      lines,
      overflow,
      onGo: go,
      onEditPlaces:
        device === "desktop"
          ? () => (editing ? finishEdit() : show("edit"))
          : device === "tablet" || more.length === 0
            ? () => (editing ? finishEdit() : show("edit"))
            : undefined,
      editingPlaces: editing,
      onResetPlaces: reset,
      canResetPlaces: canReset,
    },
  }
}
