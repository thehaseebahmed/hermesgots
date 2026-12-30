/** Places: two to four pinned shortcuts, attention-sorted More, and instant pin editing. */
import { PreviewCard } from "@base-ui/react/preview-card"
import {
  ChevronDownIcon,
  CheckIcon,
  RotateCcwIcon,
  LayoutGridIcon,
  PinIcon,
  GripVerticalIcon,
  SlidersHorizontalIcon,
} from "lucide-react"
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react"
import { cn } from "@/lib/utils"
import { useAnchoredClose } from "@/lib/anchor-place"
import { QUICK_PLACES, splitPlaces, sortByAttention } from "@/lib/places-navigation"
import { PlaceMark } from "./place-mark"
import { hubPlace, type PlaceId } from "./places"
import { TONE_CLASS, type PlaceLine } from "./menu-data"
import { useOverlayLayer } from "./overlay"
import { Layer, Presence } from "./presence"
import { useClosing } from "@/lib/motion"
import { useMouseRest } from "@/lib/use-mouse-rest"
import { PLACE_WIGGLE_ANIMATION, placeEditTone, type PlaceEditor } from "./use-places-editor"

type Lines = Partial<Record<PlaceId, PlaceLine>>
const dotTone = (line?: PlaceLine) =>
  line?.tone === "danger"
    ? "bg-destructive"
    : line?.tone === "green"
      ? "bg-success"
      : line?.dot || line?.tone === "info"
        ? "bg-info"
        : undefined

function urgentSummary(ids: readonly PlaceId[], lines: Lines) {
  const urgent = ids.filter(
    (id) => lines[id]?.tone === "danger" || lines[id]?.tone === "info" || lines[id]?.dot,
  )
  const failing = urgent.find((id) => lines[id]?.tone === "danger")
  const dot = failing ? "bg-destructive" : urgent.length ? "bg-info" : undefined
  const label = failing ? lines[failing]?.line : urgent.length ? `${urgent.length}` : undefined
  const tone = failing ? "danger" : urgent.length ? "info" : "muted"
  return { urgent, dot, label, tone } as const
}

export function PlaceIcon({ id, line, size = 20 }: { id: PlaceId; line?: PlaceLine; size?: number }) {
  const dot = dotTone(line)
  return (
    <span className="relative shrink-0">
      <PlaceMark id={id} size={size} />
      {id !== "chat" && line?.ring && (
        <span
          aria-hidden
          data-place-status
          className="absolute -inset-1.5 rounded-full border-2 border-(--hub)/30 border-t-(--hub) motion-safe:animate-spin motion-safe:[animation-duration:2s]"
        />
      )}
      {dot && (
        <span
          aria-hidden
          data-place-status
          className={cn(
            "absolute -top-0.5 -right-1.5 size-2 rounded-full ring-1 ring-background",
            dot,
          )}
        />
      )}
    </span>
  )
}

// One fifth of the row less its four 2px gaps, so a short row keeps the full row's tile size.
const DOCK_SLOT = "shrink-0 basis-[calc((100%_-_8px)/5)]"
const DOCK_TILE =
  "flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring " +
  DOCK_SLOT
const DOCK_ACTIVE = "bg-(--hub-soft) font-semibold text-(--hub-fg)"
const DOCK_IDLE = "text-muted-foreground hover:bg-accent"
const DOCK_ROW = "mx-auto mb-1.5 flex h-14 w-full max-w-[390px] flex-wrap gap-x-0.5 gap-y-1.5 px-4"

function DockPlace({
  id,
  current,
  line,
  onGo,
  overflow,
  editor,
}: {
  id: PlaceId
  current: PlaceId | null
  line?: PlaceLine
  onGo: (id: PlaceId) => void
  overflow?: boolean
  editor?: PlaceEditor
}) {
  const name = line?.name ?? hubPlace(id).name
  const active = id === current
  const content = (
    <>
      <PlaceIcon id={id} line={editor ? undefined : line} />
      {overflow && <span className="max-w-full truncate">{name}</span>}
    </>
  )
  return (
    <button
      type="button"
      data-quick-place={overflow ? undefined : id}
      data-more-place={overflow ? id : undefined}
      data-edit-place={editor ? id : undefined}
      aria-label={
        editor
          ? `${editor.pinned(id) ? "Unpin" : "Pin"} ${name}`
          : line?.line
            ? `${name}: ${line.line}`
            : name
      }
      aria-pressed={editor ? editor.pinned(id) : undefined}
      aria-current={active ? "page" : undefined}
      onPointerDown={(e) => editor?.begin(id, e)}
      onKeyDown={(e) => editor?.key(id, e)}
      onClick={() => (editor ? editor.toggle(id) : onGo(id))}
      className={cn(
        DOCK_TILE,
        !editor && active ? DOCK_ACTIVE : DOCK_IDLE,
        // Keep the hit target and scroll geometry still. Only the inset plate rotates,
        // with a one-pixel safety margin for the wiggling corners.
        editor &&
          "relative cursor-grab touch-none overflow-clip select-none active:cursor-grabbing",
        editor?.dragging === id && "opacity-55 ring-2 ring-(--hub)",
        editor?.target === id && "ring-2 ring-(--hub)",
      )}
    >
      {editor ? (
        <span
          data-place-wiggle
          className={cn(
            "pointer-events-none absolute inset-px flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-full",
            placeEditTone(editor.pinned(id)),
            PLACE_WIGGLE_ANIMATION,
          )}
        >
          {content}
        </span>
      ) : (
        content
      )}
    </button>
  )
}

export function PlacesDock({
  order,
  pinCount = QUICK_PLACES,
  current,
  lines,
  onGo,
  onMore,
  moreOpen,
  moreRef,
  dockSurface,
  editor,
}: {
  order: readonly PlaceId[]
  pinCount?: number
  current: PlaceId | null
  lines: Lines
  onGo: (id: PlaceId) => void
  onMore: () => void
  moreOpen: boolean
  moreRef?: RefObject<HTMLButtonElement | null>
  dockSurface?: RefObject<HTMLElement | null>
  editor?: PlaceEditor
}) {
  const { quick, more } = splitPlaces(order, pinCount)
  const moreActive = current !== null && more.includes(current)
  const { urgent, dot: moreDot } = urgentSummary(more, lines)
  const label = editor ? "Done" : moreOpen ? "Less" : "More"
  return (
    <nav
      ref={dockSurface}
      aria-label="Places"
      className={cn(DOCK_ROW, "flex-nowrap", editor ? "justify-start" : "justify-center")}
    >
      {quick.map((id) => (
        <DockPlace
          key={id}
          id={id}
          current={current}
          line={lines[id]}
          onGo={onGo}
          editor={editor}
        />
      ))}
      {editor &&
        Array.from({ length: Math.max(0, QUICK_PLACES - quick.length) }, (_, index) => (
          <span
            key={index}
            data-edit-slot="pinned"
            aria-hidden
            className={cn(DOCK_SLOT, "h-14 rounded-full border border-dashed border-border")}
          />
        ))}
      {!!more.length && (
        <button
          type="button"
          ref={moreRef}
          data-more-toggle
          aria-controls={moreOpen ? "places-expanded-dock" : undefined}
          aria-expanded={moreOpen}
          data-more-active={moreActive || undefined}
          aria-label={[
            label,
            !editor && moreActive && current
              ? `${lines[current]?.name ?? hubPlace(current).name} is open`
              : "",
            !moreOpen && urgent.length ? `${urgent.length} places need attention` : "",
          ]
            .filter(Boolean)
            .join(", ")}
          onClick={onMore}
          className={cn(DOCK_TILE, moreOpen ? DOCK_ACTIVE : DOCK_IDLE)}
        >
          <span className="relative">
            {editor ? (
              <CheckIcon className="size-5" aria-hidden />
            ) : moreOpen ? (
              <ChevronDownIcon className="size-5" aria-hidden />
            ) : (
              <LayoutGridIcon className="size-5" aria-hidden />
            )}
            {!moreOpen && moreDot && (
              <span
                aria-hidden
                className={cn(
                  "absolute -top-0.5 -right-1.5 size-2 rounded-full ring-1 ring-background",
                  moreDot,
                )}
              />
            )}
          </span>
          {editor && <span className="sr-only">Done</span>}
        </button>
      )}
    </nav>
  )
}

export function DesktopPlaceRow({
  id,
  current,
  line,
  onGo,
  editor,
  overflow,
}: {
  id: PlaceId
  current?: PlaceId | null
  line?: PlaceLine
  onGo?: (id: PlaceId) => void
  editor?: PlaceEditor
  overflow?: boolean
}) {
  const name = line?.name ?? hubPlace(id).name
  // The previous row is retained for the collapse animation, but is no longer current.
  const closing = useClosing()
  const on = !closing && current === id
  const content = (
    <>
      <PlaceIcon
        id={id}
        line={!editor && line ? { ...line, dot: false, tone: undefined } : undefined}
        size={18}
      />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {!editor && line?.dot && (
        <span aria-hidden data-place-status className="size-2 shrink-0 rounded-full bg-info" />
      )}
      {!editor && line?.line && (
        <span
          data-place-status
          className={cn("text-xs font-medium whitespace-nowrap", TONE_CLASS[line.tone ?? "muted"])}
        >
          {line.line}
        </span>
      )}
    </>
  )
  const row =
    "relative isolate flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-3 text-left text-sm whitespace-nowrap"
  return editor ? (
    <div
      className={cn(
        "relative flex h-11 items-center gap-1 rounded-xl",
        editor.dragging === id && "opacity-55 ring-2 ring-(--hub) ring-inset",
        editor.target === id && "ring-2 ring-(--hub) ring-inset",
      )}
    >
      <button
        type="button"
        data-edit-place={id}
        aria-label={`Move ${name}`}
        onPointerDown={(e) => editor.begin(id, e)}
        onKeyDown={(e) => editor.key(id, e)}
        className={cn(row, "cursor-grab touch-none select-none active:cursor-grabbing")}
      >
        <GripVerticalIcon
          aria-hidden
          data-place-grip
          ref={(element) => {
            if (element) editor.markGrip(id, element)
          }}
          className="size-4 shrink-0 text-muted-foreground motion-safe:data-[grip-enter]:animate-[place-grip-enter_var(--dur-short4)_var(--ease-emphasized-decelerate)_both]"
        />
        {content}
      </button>
      {(editor.pinned(id) || editor.canAddPin) && (
        <button
          type="button"
          aria-label={`${editor.pinned(id) ? "Unpin" : "Pin"} ${name}`}
          aria-pressed={editor.pinned(id)}
          onClick={() => editor.toggle(id)}
          className="grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent"
        >
          <PinIcon
            aria-hidden
            className={cn("size-4", editor.pinned(id) && "fill-current text-(--hub-fg)")}
          />
        </button>
      )}
    </div>
  ) : (
    <button
      type="button"
      data-more-place={overflow ? id : undefined}
      aria-label={line?.line ? `${name}: ${line.line}` : name}
      aria-current={on ? "page" : undefined}
      onClick={() => onGo?.(id)}
      className={cn(
        row,
        "w-full flex-none",
        on ? "font-semibold text-(--hub-fg)" : "font-medium hover:bg-accent",
      )}
    >
      {on && (
        <span
          data-side-active
          aria-hidden
          className="absolute inset-0 -z-10 rounded-xl bg-(--hub-soft)"
        />
      )}
      {content}
    </button>
  )
}

/**
 * What a mouse resting on a sidebar row shows: beside the sidebar and level with the row, moved up
 * where the window is too short. The strip before it carries the mouse over the gap between them.
 */
function BesideSidebar({
  row,
  children,
}: {
  row: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const anchor = () => {
    const at = row.current
    if (!at) return null
    return {
      contextElement: at,
      getBoundingClientRect: () => {
        const { top, height } = at.getBoundingClientRect()
        const edge = (at.closest("aside") ?? at).getBoundingClientRect()
        return new DOMRect(edge.left, top, edge.width, height)
      },
    }
  }
  return (
    <Layer ref={setHost} className="contents">
      <PreviewCard.Root open>
        <PreviewCard.Portal container={host}>
          <PreviewCard.Positioner
            anchor={anchor}
            side="right"
            align="start"
            sideOffset={12}
            alignOffset={-4}
            collisionPadding={8}
            positionMethod="fixed"
            className="z-40 before:absolute before:inset-y-0 before:right-full before:w-9"
          >
            <PreviewCard.Popup
              role="group"
              aria-label="Other places"
              className="m-menu flex max-h-[var(--available-height)] w-64 flex-col gap-1 overflow-y-auto overscroll-contain rounded-2xl bg-popover p-1 text-popover-foreground shadow-xl ring-1 ring-border"
            >
              {children}
            </PreviewCard.Popup>
          </PreviewCard.Positioner>
        </PreviewCard.Portal>
      </PreviewCard.Root>
    </Layer>
  )
}

/**
 * The desktop's More. Pressed, it opens in the sidebar above its toggle and stays until Less. While
 * it is closed, a mouse resting on it shows the same places beside the sidebar, so nothing moves
 * under the pointer and Today stays in sight (ADR 0321).
 */
export function SideMoreSection({
  order,
  pinCount = QUICK_PLACES,
  current,
  lines,
  open,
  editor,
  onToggle,
  onGo,
}: {
  order: readonly PlaceId[]
  pinCount?: number
  current: PlaceId | null
  lines: Lines
  open: boolean
  editor?: PlaceEditor
  onToggle: () => void
  onGo: (id: PlaceId) => void
}) {
  const { more } = splitPlaces(order, pinCount)
  const hidden = open ? [] : more.filter((id) => id !== current)
  const { resting, dismiss, area } = useMouseRest(hidden.length > 0)
  const toggleRow = useRef<HTMLButtonElement>(null)
  if (!more.length) return null
  const moreActive = current !== null && more.includes(current)
  const { urgent, dot, label, tone } = urgentSummary(open ? more : hidden, lines)
  const orderedMore = editor ? more : sortByAttention(more, lines)
  const visibleMore = open ? orderedMore : more.filter((id) => id === current)
  const showing = visibleMore.length > 0
  const toggleLabel = open ? "Less" : "More"
  const row =
    "relative isolate flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm whitespace-nowrap"
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <div
        role={open ? "group" : undefined}
        aria-label={open ? "More destinations" : undefined}
        inert={!showing}
        className={cn(
          "relative grid w-full transition-[grid-template-rows] duration-200 motion-reduce:transition-none",
          showing ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <Presence>
            {showing && (
              <div className="flex flex-col gap-1">
                {visibleMore.map((id) => (
                  <DesktopPlaceRow
                    key={id}
                    id={id}
                    current={current}
                    line={lines[id]}
                    onGo={onGo}
                    editor={editor}
                    overflow
                  />
                ))}
              </div>
            )}
          </Presence>
        </div>
      </div>
      <div {...area}>
        <button
          type="button"
          ref={toggleRow}
          data-more-toggle
          aria-expanded={open}
          data-more-active={moreActive || undefined}
          aria-label={[
            toggleLabel,
            !open && urgent.length ? `${urgent.length} places need attention` : "",
          ]
            .filter(Boolean)
            .join(", ")}
          onClick={() => {
            dismiss()
            onToggle()
          }}
          className={cn(row, DOCK_IDLE)}
        >
          <span className="relative shrink-0">
            <LayoutGridIcon className="size-[18px]" aria-hidden />
            {!open && dot && (
              <span
                aria-hidden
                className={cn(
                  "absolute -top-0.5 -right-1.5 size-2 rounded-full ring-1 ring-sidebar",
                  dot,
                )}
              />
            )}
          </span>
          <span className="flex-1 truncate">{toggleLabel}</span>
          {!open && label && (
            <span className={cn("text-xs font-medium whitespace-nowrap", TONE_CLASS[tone])}>
              {label}
            </span>
          )}
          {
            <ChevronDownIcon
              aria-hidden
              // Points at what More opens: beside it, then up once it stands above. Both turn the same way.
              className={cn(
                "size-4 shrink-0 transition-[rotate] duration-[var(--dur-short4)] ease-[var(--ease-emphasized-decelerate)] motion-reduce:transition-none",
                open ? "-rotate-180" : resting && "-rotate-90",
              )}
            />
          }
        </button>
        <Presence>
          {resting && (
            <BesideSidebar row={toggleRow}>
              {sortByAttention(hidden, lines).map((id, i) => (
                <div key={id} style={{ "--i": i } as CSSProperties}>
                  <DesktopPlaceRow
                    id={id}
                    current={current}
                    line={lines[id]}
                    onGo={(next) => {
                      dismiss()
                      onGo(next)
                    }}
                    overflow
                  />
                </div>
              ))}
            </BesideSidebar>
          )}
        </Presence>
      </div>
    </div>
  )
}

/** The rail's toggle lives below its scrollable destination list, never on top of a place. */
export function RailMoreToggle({
  order,
  pinCount = QUICK_PLACES,
  current,
  lines,
  open,
  onToggle,
  trigger,
  editing,
  onReset,
  canReset,
}: {
  order: readonly PlaceId[]
  pinCount?: number
  current: PlaceId | null
  lines: Lines
  open: boolean
  onToggle: () => void
  trigger: RefObject<HTMLButtonElement | null>
  editing?: boolean
  onReset?: () => void
  canReset?: boolean
}) {
  const { more } = splitPlaces(order, pinCount)
  const { urgent, dot } = urgentSummary(open ? more : more.filter((id) => id !== current), lines)
  if (!more.length) return null
  const label = editing ? "Reset places to default" : open ? "Less" : "More"
  return (
    <button
      type="button"
      ref={trigger}
      data-more-toggle
      aria-expanded={editing ? undefined : open}
      aria-label={[label, !open && urgent.length ? `${urgent.length} places need attention` : ""]
        .filter(Boolean)
        .join(", ")}
      onClick={editing ? onReset : onToggle}
      disabled={editing && !canReset}
      className={cn(
        "relative flex h-14 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-2xl text-[11px]",
        open && !editing ? DOCK_ACTIVE : DOCK_IDLE,
        "disabled:opacity-40",
      )}
    >
      <span className="relative">
        {editing ? (
          <RotateCcwIcon className="size-5" aria-hidden />
        ) : open ? (
          <ChevronDownIcon className="size-5 rotate-180" aria-hidden />
        ) : (
          <LayoutGridIcon className="size-[18px]" aria-hidden />
        )}
        {!open && dot && (
          <span
            aria-hidden
            className={cn(
              "absolute -top-0.5 -right-1.5 size-2 rounded-full ring-1 ring-sidebar",
              dot,
            )}
          />
        )}
      </span>
      {!open && <span>{label}</span>}
    </button>
  )
}

/** Same revealed row in browse and edit; no larger editor replaces it. */
export function PhonePlacesRow({
  order,
  pinCount,
  current,
  lines,
  trigger,
  dockSurface,
  editor,
  onEdit,
  onGo,
  onReset,
  canReset,
  onClose,
}: {
  order: readonly PlaceId[]
  pinCount: number
  current: PlaceId | null
  lines: Lines
  trigger: RefObject<HTMLButtonElement | null>
  dockSurface: RefObject<HTMLElement | null>
  editor?: PlaceEditor
  onEdit: () => void
  onGo: (id: PlaceId) => void
  onReset: () => void
  canReset: boolean
  onClose: () => void
}) {
  const closing = useClosing()
  const { more } = splitPlaces(order, pinCount)
  const panel = useRef<HTMLElement>(null)
  useOverlayLayer(!closing, onClose)
  useAnchoredClose(panel, trigger, onClose, {
    enabled: !closing,
    consumeOutsidePress: true,
    additionalInside: editor ? dockSurface : undefined,
  })
  useEffect(() => {
    if (!closing) panel.current?.focus({ preventScroll: true })
  }, [closing])
  return (
    <section
      ref={panel}
      role={closing ? undefined : "group"}
      tabIndex={-1}
      id={closing ? undefined : "places-expanded-dock"}
      aria-label={closing ? undefined : editor ? "Edit places" : "More destinations"}
      aria-hidden={closing || undefined}
      inert={closing}
      className="relative outline-none"
    >
      <div
        className={cn(
          DOCK_ROW,
          "h-auto max-h-[min(42dvh,248px)] [scrollbar-width:none] justify-start overflow-x-hidden overflow-y-auto overscroll-contain [&::-webkit-scrollbar]:hidden",
        )}
      >
        {(editor ? more : sortByAttention(more, lines)).map((id) => (
          <DockPlace
            key={id}
            id={id}
            current={current}
            line={lines[id]}
            onGo={onGo}
            overflow
            editor={editor}
          />
        ))}
        <button
          type="button"
          aria-label={editor ? "Reset places to default" : "Edit places"}
          disabled={!!editor && !canReset}
          onClick={editor ? onReset : onEdit}
          className={cn(DOCK_TILE, DOCK_IDLE, "disabled:opacity-40")}
        >
          {editor ? (
            <RotateCcwIcon className="size-5" aria-hidden />
          ) : (
            <SlidersHorizontalIcon className="size-5" aria-hidden />
          )}
          <span>{editor ? "Reset" : "Edit"}</span>
        </button>
      </div>
    </section>
  )
}
