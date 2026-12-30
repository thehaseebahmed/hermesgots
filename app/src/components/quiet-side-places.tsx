/**
 * The places at the quiet sidebar's foot: three icons and More. More lists every place by name, with
 * Settings and Usage under them, and is where the places are ordered and pinned (`usePlacesEditor`).
 */
import { Popover } from "@base-ui/react/popover"
import { CheckIcon, EllipsisIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { DEFAULT_PLACE_ORDER } from "@/lib/place-order"
import { QUICK_PLACES, splitPlaces } from "@/lib/places-navigation"
import { cn } from "@/lib/utils"
import { PlaceMark } from "./place-mark"
import { hubPlace, type PlaceId } from "./places"
import { usePlacesEditor } from "./use-places-editor"

export const ICON_BUTTON =
  "relative grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
export const ROW =
  "flex h-11 w-full shrink-0 items-center gap-3 rounded-xl px-3 text-left text-sm whitespace-nowrap max-sm:text-[15px] hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
export const ON = "bg-accent text-foreground"

/** A panel that opens from one of the sidebar's buttons, beside the rail or over the foot. */
export function SidePanel({
  label,
  face,
  on,
  open,
  onOpen,
  side,
  children,
}: {
  label: string
  face: ReactNode
  on?: boolean
  open: boolean
  onOpen: (open: boolean) => void
  side: "top" | "right"
  children: ReactNode
}) {
  // The panel is drawn inside the screen, where the bot's colour and the theme are set.
  const [host, setHost] = useState<HTMLElement | null>(null)
  return (
    <Popover.Root open={open} onOpenChange={onOpen}>
      <Popover.Trigger
        aria-label={label}
        title={label}
        className={cn(ICON_BUTTON, (on || open) && ON)}
      >
        {face}
      </Popover.Trigger>
      <span ref={setHost} className="contents" />
      <Popover.Portal container={host}>
        <Popover.Positioner
          side={side}
          align="end"
          sideOffset={side === "right" ? 20 : 8}
          collisionPadding={8}
          positionMethod="fixed"
          className="z-40"
        >
          <Popover.Popup
            aria-label={label}
            className="m-menu flex max-h-[var(--available-height)] w-64 flex-col overflow-y-auto overscroll-contain rounded-2xl bg-popover p-1.5 text-popover-foreground shadow-xl ring-1 ring-border outline-none"
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function PlacesFoot({
  current,
  home,
  side,
  start,
  onGo,
}: {
  current: PlaceId | null
  /** What Chat is called: Lineup's is Bots. */
  home: string
  side: "top" | "right"
  start?: "more" | "edit"
  onGo: (id: PlaceId) => void
}) {
  const [saved, setSaved] = useState<{ order: readonly PlaceId[]; pins: number }>({
    order: DEFAULT_PLACE_ORDER,
    pins: QUICK_PLACES,
  })
  const [open, setOpen] = useState(start !== undefined)
  const [editing, setEditing] = useState(start === "edit")
  const editor = usePlacesEditor(editing, saved.order, saved.pins, (order, pins) =>
    setSaved({ order, pins }),
  )
  const { quick } = splitPlaces(saved.order, saved.pins)
  // Chat heads the list above, so the foot has no need of it.
  const shown = quick.filter((id) => id !== "chat")
  const nameOf = (id: PlaceId) => (id === "chat" ? home : hubPlace(id).name)
  const inMore = current !== null && current !== "chat" && !shown.includes(current)
  return (
    <>
      {shown.map((id) => (
        <button
          key={id}
          type="button"
          title={nameOf(id)}
          aria-label={nameOf(id)}
          aria-current={id === current ? "page" : undefined}
          onClick={() => onGo(id)}
          className={cn(ICON_BUTTON, id === current && ON)}
        >
          <PlaceMark id={id} size={20} />
        </button>
      ))}
      <SidePanel
        label={inMore ? `More, ${nameOf(current)} is open` : "More"}
        face={
          inMore ? (
            <PlaceMark id={current} size={20} />
          ) : (
            <EllipsisIcon aria-hidden className="size-5" />
          )
        }
        on={inMore}
        open={open}
        onOpen={(next) => {
          setOpen(next)
          setEditing(false)
        }}
        side={side}
      >
        <nav aria-label="Places" className="flex flex-col">
          {saved.order.map((id) => {
            const pinned = editor?.pinned(id)
            return (
              <button
                key={id}
                type="button"
                data-edit-place={editor ? id : undefined}
                aria-pressed={pinned}
                aria-current={!editor && id === current ? "page" : undefined}
                onPointerDown={(e) => editor?.begin(id, e)}
                onKeyDown={(e) => editor?.key(id, e)}
                onClick={() => {
                  if (editor) return editor.toggle(id)
                  onGo(id)
                  setOpen(false)
                }}
                className={cn(
                  ROW,
                  !editor && id === current && ON,
                  editor && "cursor-grab touch-none select-none active:cursor-grabbing",
                  editor?.dragging === id && "opacity-55",
                  editor?.target === id && "ring-2 ring-(--hub) ring-inset",
                )}
              >
                <span className="text-muted-foreground">
                  <PlaceMark id={id} size={18} />
                </span>
                <span className="min-w-0 flex-1 truncate">{nameOf(id)}</span>
                {pinned && <CheckIcon aria-hidden className="size-4 text-(--hub-fg)" />}
              </button>
            )
          })}
        </nav>
        <div className="mt-1.5 flex flex-col border-t border-border pt-1.5">
          {editor ? (
            <button type="button" onClick={() => setEditing(false)} className={ROW}>
              Done
            </button>
          ) : (
            <>
              <button type="button" onClick={() => setEditing(true)} className={ROW}>
                Edit places
              </button>
              <button type="button" className={ROW}>
                Usage
              </button>
              <button type="button" className={ROW}>
                Settings
              </button>
            </>
          )}
        </div>
      </SidePanel>
    </>
  )
}
