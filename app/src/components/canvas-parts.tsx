/**
 * Canvas's parts, as the board draws them and the live place reuses them: a canvas's mark, its card
 * in the list or its widget as its face (the host's picture in the app, or the seed's drawing in a
 * story), the grid they share, and the changes beside a page: the plan waiting for your OK, the
 * build's steps, the versions and the box.
 */
import {
  ArrowLeftIcon,
  CrosshairIcon,
  EllipsisIcon,
  FileIcon,
  FrameIcon,
  HistoryIcon,
  LockIcon,
  PinIcon,
  PlusIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react"
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react"

import type { Face } from "@/lib/face"
import { tick, type Corner } from "@/lib/corners"
import { cn } from "@/lib/utils"
import { botById, type Bot } from "./bots"
import { HeadCoin, PillTitleButton } from "./thread-bar"
import {
  TILE_PX,
  cardLine,
  isEmoji,
  markIcon,
  sizeWords,
  sizeFor,
  stepsOf,
  updatedLine,
  type BuildView,
  type CanvasView,
  type Drawn,
  type VersionView,
  type WidgetSize,
} from "./canvas-data"
import { CANVAS_HUE_CLASS, canvasHueStyle } from "./canvas-hue"
import { CornerBrackets } from "./corner-brackets"
import { CoinFace } from "./coin-face"
import { FloatButton } from "./float-button"
import { MoreButton } from "./options-menu"
import { BackButton, HeadAction, PillButton, SendButton } from "./page-frame"
import { ComposerBox, PromptForm } from "./composer"
import { useDevice } from "./responsive"
import { StageList, WorkSpinner } from "./work-marks"
import { play } from "@/lib/sounds"

/** A bot's face, as a tile or card draws it. */
type Coin = { face: Face; name?: string }

/** A canvas's mark: its icon or emoji on a square in its own hue. */
export function CanvasMark({
  mark,
  hue,
  size = 36,
  className,
}: {
  mark?: string
  hue: number
  size?: number
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none inline-flex shrink-0 items-center justify-center rounded-[30%] bg-(--cv-pale) text-(--cv-ink)",
        CANVAS_HUE_CLASS,
        className,
      )}
      style={{ ...canvasHueStyle(hue), width: size, height: size }}
    >
      {isEmoji(mark) ? (
        <span style={{ fontSize: size * 0.55 }}>{mark}</span>
      ) : (
        createElement(markIcon(mark), { style: { width: size * 0.5, height: size * 0.5 } })
      )}
    </span>
  )
}

/** A short line of bars, the shape of a widget's or a page's numbers. */
function Spark({ values, hue, className }: { values: number[]; hue: number; className?: string }) {
  const top = Math.max(1, ...values)
  return (
    <span
      aria-hidden
      className={cn("flex w-full items-end gap-[3px]", CANVAS_HUE_CLASS, className)}
      style={canvasHueStyle(hue)}
    >
      {values.map((v, i) => (
        <span
          key={i}
          className={cn("flex-1 rounded-sm bg-(--cv-bar)", i < values.length - 1 && "opacity-45")}
          style={{ height: `${Math.max(8, (v / top) * 100)}%` }}
        />
      ))}
    </span>
  )
}

/**
 * A seeded widget's own face, as the host would draw it: its title and age, the value large, a line
 * under it, a spark from 4×2 and rows at 4×4. The live board draws the host's picture instead.
 */
export function DrawnWidget({
  title,
  mark,
  hue,
  size,
  drawn,
}: {
  title: string
  mark?: string
  hue: number
  size: WidgetSize
  drawn: Drawn
}) {
  const big = size === "4x4"
  const value = drawn.value ?? drawn.kpis[0]?.[1] ?? ""
  return (
    <span className="flex size-full flex-col gap-1 p-3.5 text-left">
      <span className="flex items-center gap-1.5">
        <CanvasMark mark={mark} hue={hue} size={20} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{title}</span>
        {drawn.wage && <span className="text-[11px] text-muted-foreground">{drawn.wage}</span>}
      </span>
      <span
        className="mt-auto leading-none font-semibold tracking-tight tabular-nums"
        style={{ fontSize: big ? 44 : value.length > 6 ? 28 : 34 }}
      >
        {value}
      </span>
      <span className="truncate text-[13px] text-muted-foreground">
        {drawn.sub ?? drawn.kpis[0]?.[0]}
      </span>
      {size !== "2x2" && drawn.spark && (
        <Spark values={drawn.spark} hue={hue} className={big ? "mt-2 h-16" : "mt-1 h-7"} />
      )}
      {big && drawn.wrows && (
        <span className="mt-2 flex flex-col divide-y divide-border text-[13px]">
          {drawn.wrows.map(([a, b]) => (
            <span key={a} className="flex justify-between py-1.5">
              <span>{a}</span>
              <span className="text-muted-foreground">{b}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  )
}

/** A widget on its own at its size, as a preview or the home screen shows it. */
export function WidgetFace({ size, children }: { size: WidgetSize; children: ReactNode }) {
  const [w, h] = TILE_PX[size]
  return (
    <span
      className="block shrink-0 overflow-hidden rounded-[26px] bg-card text-card-foreground ring-1 ring-border"
      style={{ width: w, height: h }}
    >
      {children}
    </span>
  )
}

/** Where a tile sits in the canvas grid: a card takes 4×2, a face its widget's size. */
const span = (size: WidgetSize) => ({
  gridColumn: `span ${size === "2x2" ? 1 : 2}`,
  gridRow: `span ${size === "4x4" ? 2 : 1}`,
})

/** Holds a pointer's moves on an element; a pointer the browser has already let go can't be held. */
function capture(el: Element, pointer: number) {
  try {
    el.setPointerCapture(pointer)
  } catch {
    // The drag still follows the moves the grid hears.
  }
}

/**
 * Whether the grid is being arranged, the one tile arranged where only one is arranged at a time,
 * the one tile whose corners resize it (the last pressed), and the tile held up while it's dragged.
 */
const Arranging = createContext<{
  editing: boolean
  chosen?: string
  sized?: string
  lifted?: string
}>({
  editing: false,
})

const WIGGLE = "motion-safe:animate-[wiggle_0.3s_ease-in-out_infinite_alternate]"
/** A tile being resized stands over the rest and holds still under the finger. */
const RESIZING = "z-20 animate-none!"

/**
 * A tile's look while it is arranged: it wiggles, holds its touches for the drag, and the one
 * dragged stands lifted.
 */
function useArranging(key: string) {
  const { editing: grid, chosen, sized, lifted } = useContext(Arranging)
  const editing = grid && (!chosen || chosen === key)
  const up = lifted === key
  return {
    editing,
    /** Its corners are drawn: one tile at a time, so two tiles' corners never meet in a gap. */
    sizing: editing && sized === key,
    tile: {
      "data-tile": key,
      className: cn(
        editing && "touch-none",
        editing && !up && WIGGLE,
        up && "z-10 scale-105 opacity-90 shadow-xl transition-transform",
      ),
    },
  }
}

/** A tile's cells across and down, in the grid's own cells. */
const cellsOf = (size: WidgetSize): [number, number] => [
  size === "2x2" ? 1 : 2,
  size === "4x4" ? 2 : 1,
]

/**
 * A tile's resize, as Mac dictation's overlay is resized: a rounded bracket round each of its four
 * corners, following the tile's own curve a few pixels out. Dragging any of them grows the tile
 * under the finger, away from the opposite corner, out of the card being what grows it whichever
 * corner is held; it ticks as it crosses into another size and lands on the nearest size it allows
 * when let go. A tap on a corner steps to the next size, and the first corner takes the arrow keys.
 * Answers the tile's box style while it is dragged, and the brackets to draw in that box.
 */
function useTileResize({
  title,
  size,
  sizes,
  radius,
  on,
  onResize,
}: {
  title: string
  size: WidgetSize
  sizes: WidgetSize[]
  /** The tile's corner radius, which the brackets follow. */
  radius: number
  on: boolean
  onResize?: (size: WidgetSize) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<{ w: number; h: number; corner: Corner }>()
  /** A press that moved, so the click it lifts as doesn't step the size too. */
  const moved = useRef(false)
  const can = on && Boolean(onResize) && sizes.length > 1
  const step = (by: 1 | -1) => {
    tick()
    onResize?.(sizes[(sizes.indexOf(size) + by + sizes.length) % sizes.length] ?? size)
  }
  const down = (corner: Corner, e: ReactPointerEvent<HTMLButtonElement>) => {
    const tile = box.current?.parentElement
    if (!tile || !onResize) return
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.focus()
    const grip = e.currentTarget
    capture(grip, e.pointerId)
    const r = tile.getBoundingClientRect()
    const [cols, rows] = cellsOf(size)
    const gap = parseFloat(getComputedStyle(tile.parentElement ?? tile).columnGap) || 0
    const cellW = (r.width - (cols - 1) * gap) / cols
    const cellH = (r.height - (rows - 1) * gap) / rows
    // It draws only from the smallest to the largest it can land on.
    const spans = [size, ...sizes].map(cellsOf)
    const across = spans.map(([c]) => c * (cellW + gap) - gap)
    const tall = spans.map(([, r]) => r * (cellH + gap) - gap)
    const { side, rise } = corner
    const x0 = e.clientX
    const y0 = e.clientY
    let w = r.width
    let h = r.height
    let shown = size
    moved.current = false
    const land = () =>
      sizeFor(Math.round((w + gap) / (cellW + gap)), Math.round((h + gap) / (cellH + gap)), sizes)
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0
      const dy = ev.clientY - y0
      if (!moved.current && Math.hypot(dx, dy) <= 8) return
      moved.current = true
      // Out of the tile is what grows it, whichever corner is held.
      w = Math.min(Math.max(...across), Math.max(Math.min(...across), r.width + side * dx))
      h = Math.min(Math.max(...tall), Math.max(Math.min(...tall), r.height + rise * dy))
      setLive({ w, h, corner })
      const next = land()
      if (next !== shown) {
        shown = next
        tick()
      }
    }
    const end = (ev: PointerEvent) => {
      grip.removeEventListener("pointermove", move)
      grip.removeEventListener("pointerup", end)
      grip.removeEventListener("pointercancel", end)
      setLive(undefined)
      if (moved.current && ev.type === "pointerup" && land() !== size) onResize(land())
    }
    grip.addEventListener("pointermove", move)
    grip.addEventListener("pointerup", end)
    grip.addEventListener("pointercancel", end)
  }
  const click = () => {
    if (moved.current) {
      moved.current = false
      return
    }
    step(1)
  }
  const key = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const by =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0
    if (!by) return
    e.preventDefault()
    step(by)
  }
  const corners = can && (
    <CornerBrackets
      radius={radius}
      label={`Make ${title} another size`}
      held={live?.corner}
      onDown={down}
      onClick={click}
      onKey={key}
    />
  )
  /** The tile's box: its cell, or while dragged its live size, held at the corner opposite. */
  const boxStyle = live
    ? {
        width: live.w,
        height: live.h,
        [live.corner.side > 0 ? "left" : "right"]: 0,
        [live.corner.rise > 0 ? "top" : "bottom"]: 0,
      }
    : { inset: 0 }
  return { box, boxStyle, corners, resizing: Boolean(live) }
}

/**
 * A canvas that shows its widget in place of its card, at the widget's size. Tapping it opens the
 * canvas, as the card does; a waiting plan rings it, a build shows its spinner, and every bot's
 * list puts the bot's face on it. A pin shows only in the order, since the widget's own head holds
 * the corner a pin would take. While the grid is arranged, the brackets at its corners drag it
 * bigger or smaller among the sizes its widget allows.
 */
export function FaceTile({
  canvas,
  size,
  sizes,
  coin,
  onOpen,
  onResize,
  children,
}: {
  canvas: CanvasView
  size: WidgetSize
  /** The sizes its widget allows, for the frame. */
  sizes?: WidgetSize[]
  /** Whose canvas, where the list holds more than one bot's. */
  coin?: Coin
  onOpen: () => void
  onResize?: (size: WidgetSize) => void
  children: ReactNode
}) {
  const working = canvas.build && canvas.build.phase !== "waiting"
  const { editing, sizing, tile } = useArranging(`${canvas.bot}/${canvas.id}`)
  const rz = useTileResize({
    title: canvas.title,
    size,
    sizes: sizes ?? [],
    radius: 26,
    on: sizing,
    onResize,
  })
  return (
    <div
      {...tile}
      className={cn("relative min-w-0", tile.className, rz.resizing && RESIZING)}
      style={span(size)}
      data-face={size}
    >
      <div ref={rz.box} className="absolute" style={rz.boxStyle}>
        <button
          type="button"
          aria-label={editing ? `${canvas.title}, ${sizeWords(size)}` : `Open ${canvas.title}`}
          onClick={editing ? undefined : onOpen}
          className={cn(
            "size-full overflow-hidden rounded-[26px] bg-card text-card-foreground ring-1",
            canvas.build?.phase === "waiting" ? "ring-2 ring-info" : "ring-border",
            canvas.archived && "opacity-60",
          )}
        >
          {children}
        </button>
        {working && !editing && (
          <span className="pointer-events-none absolute top-2.5 right-2.5 inline-flex size-6 items-center justify-center rounded-full bg-background/90 ring-1 ring-border">
            <WorkSpinner className="size-3.5" />
          </span>
        )}
        {coin && !editing && (
          <CoinFace
            coin={coin}
            size={22}
            className="pointer-events-none absolute right-2.5 bottom-2.5"
          />
        )}
        {rz.corners}
      </div>
    </div>
  )
}

/**
 * Every canvas in one grid of square cells, about the 170 px a widget step is drawn at: two or four
 * across on a phone's layout, by how wide the grid is, four on a tablet, six wider. A card takes
 * 4×2, a face its widget's size, and the grid packs the small faces into the gaps. Holding a tile
 * starts arranging it, where the grid can be arranged: on a phone only the tile held, wider every
 * tile. Those wiggle, a drag moves the one held, a tap on one opens nothing, and a tap anywhere else
 * ends it, opening nothing on another tile.
 */
export function CanvasGrid({
  children,
  label,
  editing = false,
  onEditing,
  onMove,
}: {
  children: ReactNode
  label?: string
  editing?: boolean
  /** Left out where the grid can't be arranged. */
  onEditing?: (on: boolean) => void
  /** Moves a tile to where another stands, by their keys, given the keys in the order shown. */
  onMove?: (from: string, to: string, shown: string[]) => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const gap = phone ? 12 : 16
  const box = useRef<HTMLDivElement>(null)
  const width = useWidth(box)
  const cols = phone ? phoneCols(width, gap) : device === "tablet" ? 4 : 6
  const [lifted, setLifted] = useState<string>()
  const [heldKey, setChosen] = useState<string>()
  /** On a phone one tile is arranged at a time: the one held, or the first face a story opens on. */
  const chosen = phone && editing ? heldKey : undefined
  /** The tile whose corners show: the arranged one on a phone, the last pressed wider. */
  const [pressedKey, setPressed] = useState<string>()
  const sized = editing ? (chosen ?? pressedKey) : undefined
  const grid = useRef<HTMLDivElement>(null)
  const liftedNow = useRef<string>(undefined)
  /** The tile the held one last moved to, so hovering on over it doesn't move it back and forth. */
  const lastOver = useRef<string>(undefined)
  const held = useRef<{ timer?: ReturnType<typeof setTimeout>; x: number; y: number } | undefined>(
    undefined,
  )
  /** The next click is the lift of a hold or a drag, not a tap: it opens and ends nothing. */
  const swallow = useRef(false)
  const arrangeable = Boolean(onEditing && onMove)

  const keyAt = (x: number, y: number) =>
    (document.elementFromPoint(x, y)?.closest("[data-tile]") as HTMLElement | null)?.dataset.tile
  const shownKeys = () =>
    [...(grid.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? [])].flatMap((t) =>
      t.dataset.tile ? [t.dataset.tile] : [],
    )

  const lift = (key: string, pointer: number) => {
    liftedNow.current = key
    lastOver.current = undefined
    setLifted(key)
    play("lift")
    if (grid.current) capture(grid.current, pointer)
  }
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!arrangeable || e.button !== 0) return
    if ((e.target as HTMLElement).closest("[data-resize]")) return
    const key = (e.target as HTMLElement).closest<HTMLElement>("[data-tile]")?.dataset.tile
    if (!key) return
    if (editing) {
      if (chosen && key !== chosen) return
      setPressed(key)
      return lift(key, e.pointerId)
    }
    const pointer = e.pointerId
    held.current = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        swallow.current = true
        setChosen(key)
        setPressed(key)
        onEditing?.(true)
        navigator.vibrate?.(10)
        lift(key, pointer)
      }, HOLD_MS),
    }
  }
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const h = held.current
    if (h?.timer && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8) {
      clearTimeout(h.timer)
      held.current = undefined
    }
    if (!lifted || !onMove) return
    const over = keyAt(e.clientX, e.clientY)
    if (!over || over === lifted || over === lastOver.current) return
    lastOver.current = over
    onMove(lifted, over, shownKeys())
  }
  const up = () => {
    if (liftedNow.current) swallow.current = true
    if (held.current?.timer) clearTimeout(held.current.timer)
    held.current = undefined
    if (liftedNow.current) play("drop")
    liftedNow.current = undefined
    lastOver.current = undefined
    setLifted(undefined)
  }
  useEffect(() => () => clearTimeout(held.current?.timer), [])
  // A story opens arranging with no tile held: it arranges the first face, or sizes it wider.
  useEffect(() => {
    if (!editing || (phone ? heldKey : pressedKey)) return
    const first = grid.current?.querySelector<HTMLElement>("[data-face]") ?? undefined
    const key = first?.dataset.tile ?? shownKeys()[0]
    if (phone) setChosen(key)
    else setPressed(key)
  }, [phone, editing, heldKey, pressedKey])
  // A tap anywhere but on a tile being arranged ends arranging, and opens nothing on another tile. A
  // tap rather than a press, so a scroll keeps it; the click a drag lifts as is no tap.
  useEffect(() => {
    if (!editing || !onEditing) return
    const away = (e: MouseEvent) => {
      const target = e.target as Element | null
      if (swallow.current && grid.current?.contains(target)) return
      const tile = (target?.closest?.("[data-tile]") as HTMLElement | null)?.dataset.tile
      if (tile && (!chosen || tile === chosen)) return
      if (tile) {
        e.preventDefault()
        e.stopPropagation()
      }
      onEditing(false)
    }
    document.addEventListener("click", away, true)
    return () => document.removeEventListener("click", away, true)
  }, [editing, onEditing, chosen])
  // A touch that lifts a tile mid-press would otherwise scroll the page, which cancels the drag: a
  // touch-action set once the press has begun doesn't reach it, so its moves are held here.
  useEffect(() => {
    const el = grid.current
    if (!el || !arrangeable) return
    const hold = (e: TouchEvent) => {
      if (liftedNow.current) e.preventDefault()
    }
    el.addEventListener("touchmove", hold, { passive: false })
    return () => el.removeEventListener("touchmove", hold)
  }, [arrangeable])

  return (
    <div ref={box} className="@container" aria-label={label}>
      <Arranging.Provider value={{ editing, chosen, sized, lifted }}>
        <div
          ref={grid}
          className={cn("grid", arrangeable && "select-none")}
          style={{
            gap,
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridAutoRows: `calc((100cqw - ${(cols - 1) * gap}px) / ${cols})`,
            gridAutoFlow: "row dense",
          }}
          onPointerDownCapture={() => {
            // A touch drag lifts with no click, so a mark it left would eat the next tap.
            swallow.current = false
          }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onContextMenu={arrangeable ? (e) => e.preventDefault() : undefined}
          onClickCapture={(e) => {
            if (!swallow.current) return
            swallow.current = false
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          {children}
        </div>
      </Arranging.Provider>
    </div>
  )
}

/** How long a press holds before it starts arranging the grid. */
const HOLD_MS = 450

/** The cell a widget step is drawn at, which the grid's cells stay near. */
const CELL = 170

/**
 * Columns for a phone's layout, which a 768 px tablet held upright draws too: two on a phone and
 * four once three 170 px cells would fit, so a widget isn't drawn twice its size there and four
 * cells never get narrower than about 125 px. Never three, since a card takes two.
 */
// oxlint-disable-next-line react/only-export-components
export function phoneCols(width: number, gap: number) {
  return width && (width + gap) / (CELL + gap) >= 3 ? 4 : 2
}

/** An element's width, again on every resize; 0 until it's measured. */
function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.clientWidth)
    if (typeof ResizeObserver === "undefined") return
    const seen = new ResizeObserver(() => setWidth(el.clientWidth))
    seen.observe(el)
    return () => seen.disconnect()
  }, [ref])
  return width
}

/** A page's bars, as a canvas's card and a story's page draw its numbers. */
export function PageBars({
  bars,
  hue,
  className,
}: {
  bars: number[]
  hue: number
  className?: string
}) {
  return <Spark values={bars} hue={hue} className={className} />
}

/** The sizes a card comes in. */
const CARD_SIZES: WidgetSize[] = ["2x2", "4x2"]

/**
 * A canvas in the list: its picture or bars, its title, what it's doing or when it last changed,
 * and its marks: a widget, a pin, a lock for one from the Gallery, and its bot's face for everyone's.
 * It takes 4×2 cells, or 2×2 made small, where its picture keeps the room and the line under the
 * title is left to the bigger card. While the grid is arranged, the brackets at its corners size it.
 */
export function CanvasCard({
  canvas,
  art,
  face,
  coin,
  small = false,
  onResize,
  onOpen,
}: {
  canvas: CanvasView
  /** Its picture: the host's tile image, or the seed's bars. */
  art: ReactNode
  face?: boolean
  /** A real bot's face, in place of the seed's. */
  coin?: Coin
  /** Drawn at 2×2. */
  small?: boolean
  /** Left out where the card can't change size. */
  onResize?: (size: WidgetSize) => void
  onOpen: () => void
}) {
  const line = cardLine(canvas)
  const size: WidgetSize = small ? "2x2" : "4x2"
  const { editing, sizing, tile } = useArranging(`${canvas.bot}/${canvas.id}`)
  const rz = useTileResize({
    title: canvas.title,
    size,
    sizes: CARD_SIZES,
    radius: 24,
    on: sizing && Boolean(onResize),
    onResize,
  })
  return (
    <div
      {...tile}
      data-card={size}
      className={cn("relative min-w-0", tile.className, rz.resizing && RESIZING)}
      style={span(size)}
    >
      <div ref={rz.box} className="absolute" style={rz.boxStyle}>
        <button
          type="button"
          data-sound={editing ? "none" : undefined}
          aria-label={editing ? `${canvas.title}, ${sizeWords(size)}` : undefined}
          onClick={editing ? undefined : onOpen}
          className={cn(
            "flex size-full min-w-0 flex-col overflow-hidden rounded-3xl bg-card text-left ring-1",
            canvas.build?.phase === "waiting" ? "ring-2 ring-info" : "ring-border",
            canvas.archived && "opacity-60",
          )}
        >
          <span
            className={cn(
              "relative flex min-h-0 flex-1 items-end overflow-hidden bg-(--cv-plate) pb-3",
              small ? "px-3" : "px-4",
              CANVAS_HUE_CLASS,
            )}
            style={canvasHueStyle(canvas.hue)}
          >
            {art}
            <span
              className={cn("absolute flex gap-1.5", small ? "top-2.5 left-2.5" : "top-3 left-3")}
            >
              {canvas.widget && !small && (
                <span className="inline-flex h-6 items-center rounded-full bg-background/85 px-2 text-[11px] font-semibold whitespace-nowrap">
                  Widget
                </span>
              )}
              {canvas.foreign && (
                <span className="inline-flex size-6 items-center justify-center rounded-full bg-background/85">
                  <LockIcon aria-label="From the Gallery" className="size-3.5" />
                </span>
              )}
            </span>
            {canvas.pinned && (
              <PinIcon
                aria-label="Pinned"
                className={cn("absolute size-4", small ? "top-3 right-3" : "top-3.5 right-3.5")}
              />
            )}
          </span>
          <span className={cn("flex items-center", small ? "gap-2 p-2.5" : "gap-2.5 p-3.5")}>
            <CanvasMark mark={canvas.mark} hue={canvas.hue} size={small ? 24 : 32} />
            <span className="min-w-0 flex-1">
              <span
                className={cn("block truncate font-semibold", small ? "text-sm" : "text-[15px]")}
              >
                {canvas.title}
              </span>
              {!small && (
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-[13px]",
                    line.tone === "info" ? "font-medium text-info-ink" : "text-muted-foreground",
                  )}
                >
                  {line.tone === "work" && <WorkSpinner className="size-3.5" />}
                  <span className="truncate">{line.t}</span>
                </span>
              )}
            </span>
            {small && line.tone === "work" && <WorkSpinner className="size-3.5 shrink-0" />}
            {face && <CoinFace coin={coin ?? botById(canvas.bot)} size={small ? 20 : 26} />}
          </span>
        </button>
        {rz.corners}
      </div>
    </div>
  )
}

/**
 * A canvas's header. On a phone it is the floating pieces a thread and a room have: 48px back, the
 * bot's coin with the mark at its corner and the title in a pill, History and the menu. Wider, it is
 * the row a meeting's page has.
 */
export function CanvasHead({
  title,
  line,
  mark,
  hue,
  backLabel,
  onBack,
  onProfile,
  onWidget,
  historyOpen,
  onHistory,
  onMore,
  bot,
}: {
  /** The bot's coin, with the canvas mark at its corner, where a start page's coin lands as it opens. */
  bot?: Bot
  title: string
  /** When it was last updated; left out before its first version. */
  line?: string
  mark?: string
  hue: number
  backLabel?: string
  onBack?: () => void
  /** Opens the bot's profile from its coin. */
  onProfile?: () => void
  /** Left out where the host has no widgets; a phone keeps Widget in the menu. */
  onWidget?: () => void
  historyOpen?: boolean
  onHistory?: () => void
  onMore: (button: HTMLElement) => void
}) {
  const back = backLabel ?? "Canvas"
  const headMark = (coin: number, solo: number, corner: number) =>
    bot ? (
      <span className="relative inline-flex shrink-0">
        <HeadCoin bot={bot} size={coin} onProfile={onProfile} />
        <CanvasMark
          mark={mark}
          hue={hue}
          size={corner}
          className="absolute -right-1 -bottom-1 ring-2 ring-background"
        />
      </span>
    ) : (
      <CanvasMark mark={mark} hue={hue} size={solo} />
    )
  const text = (
    <div className="min-w-0">
      <h2 className="truncate text-sm leading-tight font-semibold">{title}</h2>
      {line && <p className="truncate text-xs leading-tight text-muted-foreground">{line}</p>}
    </div>
  )
  const titleOpensProfile = Boolean(bot && onProfile)
  if (useDevice() === "phone")
    return (
      <header className="grid shrink-0 grid-cols-[48px_minmax(0,1fr)_48px_48px] items-center gap-2 px-3 py-2">
        <FloatButton aria-label={`Back to ${back}`} onClick={onBack}>
          <ArrowLeftIcon aria-hidden />
        </FloatButton>
        <div
          className={cn(
            "flex h-12 max-w-full min-w-0 items-center gap-2 justify-self-center rounded-full bg-background/85 shadow-sm ring-1 ring-border backdrop-blur-md",
            titleOpensProfile ? "pl-2" : "py-1.5 pr-4 pl-2",
          )}
        >
          {headMark(32, 32, 18)}
          {titleOpensProfile ? (
            <PillTitleButton
              label={`${title}. Open ${bot!.name}’s profile`}
              onClick={onProfile!}
              offset="-ml-0.5 pl-0.5"
            >
              {text}
            </PillTitleButton>
          ) : (
            text
          )}
        </div>
        <FloatButton aria-label="History" onClick={onHistory}>
          <HistoryIcon aria-hidden />
        </FloatButton>
        <FloatButton
          aria-label="Canvas options"
          aria-haspopup="menu"
          onClick={(e) => onMore(e.currentTarget)}
        >
          <EllipsisIcon aria-hidden />
        </FloatButton>
      </header>
    )
  return (
    <header className="flex shrink-0 items-center gap-3 px-7 pt-5 pb-2">
      <BackButton to={back} onClick={onBack} />
      {headMark(36, 40, 20)}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-lg font-semibold">{title}</h2>
        {line && <p className="truncate text-sm text-muted-foreground">{line}</p>}
      </div>
      {onWidget && (
        <HeadAction icon={FrameIcon} onClick={onWidget}>
          Widget
        </HeadAction>
      )}
      <HeadAction icon={HistoryIcon} dark={historyOpen} onClick={onHistory}>
        History
      </HeadAction>
      <MoreButton label="Canvas options" onOpen={onMore} />
    </header>
  )
}

/** A live canvas's header. How its build is going is the edit button's and History's to say. */
export function PageHeader({
  canvas,
  ...rest
}: { canvas: CanvasView } & Omit<
  ComponentProps<typeof CanvasHead>,
  "title" | "line" | "mark" | "hue"
>) {
  return (
    <CanvasHead
      title={canvas.title}
      line={updatedLine(canvas)}
      mark={canvas.mark}
      hue={canvas.hue}
      {...rest}
    />
  )
}

/** The band over a canvas from the Gallery or a file: it runs locked down until you trust it. */
export function ForeignBand({ onTrust }: { onTrust: () => void }) {
  return (
    <div className="flex items-center gap-3 bg-warning/15 px-4 py-2.5 text-sm">
      <LockIcon aria-hidden className="size-4 shrink-0" />
      <span className="flex-1">From the Gallery. Runs locked down until you trust it.</span>
      <PillButton size={44} onClick={onTrust}>
        Trust
      </PillButton>
    </div>
  )
}

/**
 * The band over a Gallery canvas the store has moved past: Update takes the newer page, unless it
 * needs a newer plugin; a canvas the store no longer lists says so.
 */
export function GalleryBand({
  latest,
  needs,
  busy,
  onUpdate,
}: {
  latest?: string
  needs?: string
  busy?: boolean
  onUpdate: () => void
}) {
  return (
    <div className="flex items-center gap-3 bg-info/15 px-4 py-2.5 text-sm">
      <span className="flex-1">
        {!latest
          ? "No longer in the Gallery."
          : needs
            ? `Version ${latest} needs plugin ${needs}.`
            : `Version ${latest} is in the Gallery.`}
      </span>
      {latest && !needs && (
        <PillButton size={44} disabled={busy} onClick={onUpdate}>
          Update
        </PillButton>
      )}
    </div>
  )
}

/** The band while you point at a part of the page. */
export function PointBand({ onCancel }: { onCancel: () => void }) {
  return (
    <div className="flex items-center gap-3 bg-info/15 px-4 py-2.5 text-sm font-medium text-info-ink">
      <CrosshairIcon aria-hidden className="size-4 shrink-0" />
      <span className="flex-1">Tap a part of the page</span>
      <PillButton size={44} onClick={onCancel}>
        Cancel
      </PillButton>
    </div>
  )
}

/** Where a canvas has no page yet: the plan waits, the first version is building, or nothing yet. */
export function NoPage({ build }: { build?: BuildView }) {
  const waiting = build?.phase === "waiting"
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      {build && !waiting && <WorkSpinner className="size-6" />}
      <p className="text-lg font-semibold">
        {waiting
          ? "The plan waits for your OK"
          : build
            ? "Building the first version…"
            : "Nothing published yet"}
      </p>
      <p className="max-w-xs text-sm text-muted-foreground">
        {waiting
          ? "Approve it in Change it, or type there to change the plan."
          : build
            ? "It goes live once it passes its checks."
            : "Ask for a change to build its first version."}
      </p>
    </div>
  )
}

/** A seeded canvas's page, as the bot might have written it: its numbers, a week of bars, its rows. */
export function DrawnPage({ title, hue, drawn }: { title: string; hue: number; drawn: Drawn }) {
  const phone = useDevice() === "phone"
  return (
    <div className={cn("mx-auto flex w-full max-w-[880px] flex-col gap-4", phone ? "p-4" : "p-8")}>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <div className="grid grid-cols-3 gap-3">
        {drawn.kpis.map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-card p-3 ring-1 ring-border">
            <p className="text-xs text-muted-foreground">{k}</p>
            <p className="truncate text-lg font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <div data-part="bars" className="rounded-2xl bg-card p-4 ring-1 ring-border">
        <PageBars bars={drawn.bars} hue={hue} className="h-32" />
      </div>
      {drawn.rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-2xl bg-card px-4 ring-1 ring-border">
          {drawn.rows.map(([a, b]) => (
            <li key={a} className="flex justify-between py-3 text-[15px]">
              <span>{a}</span>
              <span className="text-muted-foreground">{b}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A build's steps: plan, build or draw the widget, then the checks on phone and tablet. */
export function BuildSteps({ build }: { build: BuildView }) {
  return (
    <StageList
      steps={stepsOf(build).map((s) => ({
        t: s.name,
        done: s.state === "done",
        now: s.state === "now",
      }))}
    />
  )
}

/** A plan that waits for your OK: what was asked, the bot's plan in its words, Approve and Stop. */
export function PlanCard({
  build,
  onApprove,
  onStop,
}: {
  build: BuildView
  onApprove: () => void
  onStop: () => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-[22px] p-4 ring-2 ring-info">
      <p className="text-sm font-semibold text-info-ink">Waiting for your OK</p>
      {build.ask && <p className="text-[15px] font-medium">{build.ask}</p>}
      {build.plan && <p className="text-[15px] text-foreground/80">{build.plan}</p>}
      <div className="flex gap-2">
        <PillButton size={44} dark className="flex-1" onClick={onApprove}>
          Approve
        </PillButton>
        <PillButton size={44} className="flex-1" onClick={onStop}>
          Stop
        </PillButton>
      </div>
      <p className="text-[13px] text-muted-foreground">Type below to change the plan.</p>
    </div>
  )
}

/** The versions: each one's line, the live one marked, and Go back to this on the rest. */
export function VersionList({
  versions,
  live,
  onRestore,
}: {
  versions: VersionView[]
  live: number
  onRestore: (version: number) => void
}) {
  if (!versions.length) return null
  return (
    <section aria-label="Versions" className="flex flex-col gap-1">
      <h3 className="text-[15px] font-semibold">Versions</h3>
      <ul className="flex flex-col divide-y divide-border">
        {versions.map((v) => (
          <li key={v.version} className="flex items-center gap-3 py-2.5">
            <span className="w-8 text-sm font-semibold tabular-nums">v{v.version}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px]">{v.line}</span>
              <span className="block text-xs text-muted-foreground">
                {[
                  v.when,
                  v.version === live ? "Live" : undefined,
                  v.checked ? "checked" : undefined,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            {v.version !== live && (
              <PillButton
                size={44}
                label={`Go back to v${v.version}`}
                onClick={() => onRestore(v.version)}
              >
                <RotateCcwIcon aria-hidden className="size-3.5" />
                Go back
              </PillButton>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The box under the changes: say what to change, or point at a part of the page first. */
export function ChangeBox({
  value,
  onChange,
  onSend,
  planning,
  pointAt,
  onPoint,
  onUnpoint,
  onAdd,
  onPasteFiles,
  files,
  label,
}: {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  /** The plan waits, so what's typed changes the plan. */
  planning?: boolean
  /** The part pointed at, as its label. */
  pointAt?: string
  onPoint?: () => void
  onUnpoint?: () => void
  /** Adds images or files to go with the ask, a sample to copy or data to show. */
  onAdd?: () => void
  onPasteFiles?: (files: File[]) => void
  files?: { name: string; onRemove: () => void }[]
  /** The box's words where neither Change it nor Change the plan fits. */
  label?: string
}) {
  const chips = (
    <>
      {pointAt && (
        <span className="inline-flex h-9 max-w-full items-center gap-1.5 self-start rounded-full bg-info/15 pr-1 pl-3 text-xs font-medium text-info-ink">
          <CrosshairIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{pointAt}</span>
          <button
            type="button"
            aria-label="Stop pointing"
            onClick={onUnpoint}
            className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full before:absolute before:-inset-2 before:content-[''] hover:bg-info/20"
          >
            <XIcon aria-hidden className="size-3.5" />
          </button>
        </span>
      )}
      {files?.map((f, i) => (
        <span
          key={`${f.name}-${i}`}
          className="inline-flex h-9 max-w-[220px] items-center gap-1.5 rounded-full bg-background pr-1 pl-3 text-xs font-medium shadow-sm"
        >
          <FileIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{f.name}</span>
          <button
            type="button"
            aria-label={`Remove ${f.name}`}
            onClick={f.onRemove}
            className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground before:absolute before:-inset-2 before:content-[''] hover:bg-accent hover:text-foreground"
          >
            <XIcon aria-hidden className="size-3.5" />
          </button>
        </span>
      ))}
    </>
  )
  return (
    <ComposerBox files={pointAt || files?.length ? chips : undefined}>
      <PromptForm
        multiline
        value={value}
        onChange={onChange}
        onSend={onSend}
        onPasteFiles={onPasteFiles}
        label={label ?? (planning ? "Change the plan…" : "Change it…")}
        before={
          onPoint || onAdd ? (
            <>
              {onAdd && (
                <button
                  type="button"
                  aria-label="Add images or files"
                  onClick={onAdd}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
                >
                  <PlusIcon aria-hidden className="size-5" />
                </button>
              )}
              {onPoint && (
                <button
                  type="button"
                  aria-label="Point at a part of the page"
                  onClick={onPoint}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
                >
                  <CrosshairIcon aria-hidden className="size-5" />
                </button>
              )}
            </>
          ) : undefined
        }
        after={(typed) => <SendButton typed={typed} />}
      />
    </ComposerBox>
  )
}

/**
 * The changes beside a page, or over it on a phone: the plan waiting for your OK or the build's
 * steps, then the versions, with the box at the foot.
 */
export function ChangesPanel({
  canvas,
  botName,
  versions,
  onClose,
  onApprove,
  onStop,
  onRestore,
  box,
  note,
}: {
  canvas: CanvasView
  botName: string
  versions: VersionView[]
  onClose: () => void
  onApprove: () => void
  onStop: () => void
  onRestore: (version: number) => void
  box: ReactNode
  /** A line from the host, such as why the last build stopped. */
  note?: string
}) {
  const phone = useDevice() === "phone"
  const build = canvas.build
  return (
    <aside
      aria-label="Changes"
      className={cn(
        "flex min-h-0 flex-col bg-background",
        phone ? "absolute inset-0 z-20" : "w-[380px] shrink-0 border-l border-border",
      )}
    >
      <header className="flex items-center gap-2 px-4 pt-3 pb-2">
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold">Changes</span>
          <span className="block truncate text-xs text-muted-foreground">
            {canvas.title} · {botName}
          </span>
        </span>
        <button
          type="button"
          aria-label="Close the changes"
          onClick={onClose}
          className="inline-flex size-11 items-center justify-center rounded-full bg-muted hover:bg-accent"
        >
          <XIcon aria-hidden className="size-5" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-4">
        {build?.phase === "waiting" ? (
          <PlanCard build={build} onApprove={onApprove} onStop={onStop} />
        ) : build ? (
          <>
            {build.ask && <p className="text-[15px] font-medium">{build.ask}</p>}
            <BuildSteps build={build} />
          </>
        ) : null}
        {note && (
          <p className="rounded-2xl bg-destructive/10 p-3 text-sm text-destructive-ink">{note}</p>
        )}
        <VersionList versions={versions} live={canvas.version} onRestore={onRestore} />
        {!build && !versions.length && !note && (
          <p className="text-sm text-muted-foreground">
            Say what to change. Each change is checked, then goes live as a new version.
          </p>
        )}
      </div>
      <div className="border-t border-border p-3">{box}</div>
    </aside>
  )
}
