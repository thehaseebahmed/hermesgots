/**
 * The places as tiles in the phone dock's five columns: the pinned ones and More, with the rest
 * unfolding under them. The order, the pins and the editing are the app's own (`usePlacesEditor`);
 * a tile names its place, so one row says what four did.
 */
import {
  CheckIcon,
  ChevronUpIcon,
  LayoutGridIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import { DEFAULT_PLACE_ORDER, isDefaultPlaceOrder } from "@/lib/place-order"
import { QUICK_PLACES, sortByAttention, splitPlaces } from "@/lib/places-navigation"
import { cn } from "@/lib/utils"
import { hubPlace, type PlaceId } from "./places"
import { PlaceIcon } from "./places-navigation"
import { DAY_PLACES } from "./side-day-data"
import { PLACE_WIGGLE_ANIMATION, placeEditTone, usePlacesEditor } from "./use-places-editor"

const LINES: Partial<Record<PlaceId, (typeof DAY_PLACES)[keyof typeof DAY_PLACES]>> = DAY_PLACES

/** The places' order, their pins and what is open, held by the sidebar so every form of it agrees. */
// oxlint-disable-next-line react/only-export-components
export function useDayPlaces(start?: "more" | "edit", home = "Chat") {
  const [saved, setSaved] = useState<{ order: readonly PlaceId[]; pins: number }>({
    order: DEFAULT_PLACE_ORDER,
    pins: QUICK_PLACES,
  })
  const [mode, setMode] = useState<"more" | "edit" | undefined>(start)
  const write = (order: readonly PlaceId[], pins: number) => setSaved({ order, pins })
  const editor = usePlacesEditor(mode === "edit", saved.order, saved.pins, write)
  const { quick, more } = splitPlaces(saved.order, saved.pins)
  return {
    /** What a place is called here: Lineup's Chat is Bots. */
    nameOf: (id: PlaceId) => (id === "chat" ? home : hubPlace(id).name),
    quick,
    more: editor ? more : sortByAttention(more, LINES),
    mode,
    setMode,
    editor,
    canReset: !isDefaultPlaceOrder(saved.order) || saved.pins !== QUICK_PLACES,
    reset: () => write(DEFAULT_PLACE_ORDER, QUICK_PLACES),
  }
}

export type DayPlaces = ReturnType<typeof useDayPlaces>

const TILE =
  "day-tile relative flex h-15 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
const REST = "text-muted-foreground hover:bg-accent hover:text-foreground"
const ON = "bg-(--hub-soft) font-semibold text-(--hub-fg)"

function Name({ children }: { children: ReactNode }) {
  return <span className="day-tile-name max-w-full truncate tracking-tight">{children}</span>
}

interface TilesProps {
  current: PlaceId | null
  places: DayPlaces
  /** The bot's host is away, so no place has anything live to say. */
  away?: boolean
  onGo: (id: PlaceId) => void
}

function Tile({ id, current, places, away, onGo }: TilesProps & { id: PlaceId }) {
  const { editor } = places
  const name = places.nameOf(id)
  const line = away ? undefined : LINES[id]
  const on = id === current
  return (
    <button
      type="button"
      data-edit-place={editor ? id : undefined}
      title={line && !editor ? `${name}: ${line.line}` : undefined}
      aria-label={
        editor
          ? `${editor.pinned(id) ? "Unpin" : "Pin"} ${name}`
          : line
            ? `${name}: ${line.line}`
            : name
      }
      aria-pressed={editor ? editor.pinned(id) : undefined}
      aria-current={on ? "page" : undefined}
      onPointerDown={(e) => editor?.begin(id, e)}
      onKeyDown={(e) => editor?.key(id, e)}
      onClick={() => (editor ? editor.toggle(id) : onGo(id))}
      className={cn(
        TILE,
        !editor && (on ? ON : REST),
        editor && "cursor-grab touch-none select-none active:cursor-grabbing",
        editor && placeEditTone(editor.pinned(id)),
        editor && PLACE_WIGGLE_ANIMATION,
        editor?.dragging === id && "opacity-55 ring-2 ring-(--hub) ring-inset",
        editor?.target === id && "ring-2 ring-(--hub) ring-inset",
      )}
    >
      <PlaceIcon id={id} line={editor ? undefined : line} />
      <Name>{name}</Name>
    </button>
  )
}

const GRID = "grid grid-cols-5 gap-0.5"

/** The rest of the places, then Edit, or Reset while editing. */
function MoreTiles(props: TilesProps) {
  const { places } = props
  const { editor } = places
  const Icon = editor ? RotateCcwIcon : SlidersHorizontalIcon
  return (
    <>
      {places.more.map((id) => (
        <Tile key={id} id={id} {...props} />
      ))}
      <button
        type="button"
        aria-label={editor ? "Reset places to default" : "Edit places"}
        disabled={!!editor && !places.canReset}
        onClick={editor ? places.reset : () => places.setMode("edit")}
        className={cn(TILE, REST, "disabled:opacity-40")}
      >
        <Icon aria-hidden className="size-5" />
        <Name>{editor ? "Reset" : "Edit"}</Name>
      </button>
    </>
  )
}

export function PlaceTiles({
  all,
  ...tiles
}: TilesProps & {
  /** Every place at once, in the panel the rail's More opens; it needs no More of its own. */
  all?: boolean
}) {
  const { current, places, away } = tiles
  const { quick, more, mode, setMode, editor, nameOf } = places
  const open = all || mode !== undefined
  // A folded place that is open, or has news, is said by More itself.
  const inMore = !open && current !== null && more.includes(current)
  const news = !open && !away && more.some((id) => LINES[id]?.dot)
  const tile = (id: PlaceId) => <Tile key={id} id={id} {...tiles} />
  return (
    <nav
      aria-label="Places"
      className="flex flex-col gap-0.5"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !editor) return
        e.stopPropagation()
        setMode("more")
      }}
    >
      <div className={GRID}>
        {quick.map(tile)}
        {editor &&
          Array.from({ length: Math.max(0, QUICK_PLACES - quick.length) }, (_, i) => (
            <span
              key={i}
              aria-hidden
              data-edit-slot="pinned"
              className="day-tile h-15 rounded-2xl border border-dashed border-border"
            />
          ))}
        {(!all || editor) && more.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={
              editor
                ? "Done"
                : open
                  ? "Less"
                  : inMore && current
                    ? `More, ${nameOf(current)} is open`
                    : news
                      ? "More, with news"
                      : "More"
            }
            onClick={() => setMode(editor ? "more" : open ? undefined : "more")}
            className={cn(TILE, editor || inMore ? ON : REST)}
          >
            <span className="relative">
              {editor ? (
                <CheckIcon aria-hidden className="size-5" />
              ) : inMore && current ? (
                <PlaceIcon id={current} line={LINES[current]} />
              ) : open ? (
                <ChevronUpIcon aria-hidden className="size-5" />
              ) : (
                <LayoutGridIcon aria-hidden className="size-5" />
              )}
              {news && !inMore && (
                <span
                  aria-hidden
                  className="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-info ring-1 ring-sidebar"
                />
              )}
            </span>
            <Name>
              {editor
                ? "Done"
                : inMore && current
                  ? hubPlace(current).name
                  : open
                    ? "Less"
                    : "More"}
            </Name>
          </button>
        )}
        {all && <MoreTiles {...tiles} />}
      </div>
      {!all && (
        <div
          inert={!open}
          className={cn(
            "grid transition-[grid-template-rows] duration-[var(--dur-short4)] ease-[var(--ease-emphasized-decelerate)] motion-reduce:transition-none",
            open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <div className={GRID}>
              <MoreTiles {...tiles} />
            </div>
          </div>
        </div>
      )}
    </nav>
  )
}
