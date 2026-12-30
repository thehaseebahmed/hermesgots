import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react"

import { tick, type Corner } from "@/lib/corners"
import { cn } from "@/lib/utils"
import { CornerBrackets } from "./corner-brackets"
import { nearestWidgetSize, WIDGET_SIZES, WIDGET_SPAN, type WidgetSize } from "@/lib/widget-sizes"

/** A launcher cell and the gap between two, so two cells are a 170 px tile and four are 356. */
const CELL = 77
const GAP = 16
const STEP = CELL + GAP
const SIDE = 4 * CELL + 3 * GAP
/**
 * The home screen drawn round it is 6×6 with the widget one cell in from the top left, so even at
 * 4×4 it stands among free cells on every side, as a widget on a home screen does, and its top and
 * left brackets have room to be dragged.
 */
const CELLS = 6
const BOX = CELLS * STEP
/**
 * As wide as the grid is ever drawn: what a 390 px phone's sheet leaves it, which scales it down.
 * A wider screen draws it no bigger, since a widget only ever stands on a phone.
 */
const WIDEST = 350
/** Where the widget's own cell starts: one cell in, past half a gap. */
const AT = STEP + GAP / 2

/** The smallest size that reaches a cell, counted from 1 at the top left. */
const reaching = (col: number, row: number): WidgetSize =>
  WIDGET_SIZES.find((s) => col <= WIDGET_SPAN[s][0] && row <= WIDGET_SPAN[s][1]) ?? "4x4"

const px = (cells: number) => cells * CELL + (cells - 1) * GAP
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/**
 * A widget on a home screen's grid, drawn as lines between its cells, sized as Canvas's tiles and
 * Mac dictation's overlay are: a rounded bracket round each of its corners, and dragging any of them
 * grows or shrinks the widget itself under the finger, out of the widget being what grows it, drawn
 * for the nearest size it comes in, with a tick as it crosses into another; let go, it lands on that
 * size. A tap on a cell sizes it to the smallest size that reaches that cell, and the first bracket,
 * drawn outside the scaled grid so it stays 44 px, takes the arrow keys. Shown in the widget sheet,
 * which draws `children` for whatever size is under the finger.
 */
export function WidgetResizeGrid({
  size,
  made,
  onSize,
  children,
}: {
  size: WidgetSize
  /** The sizes the widget is made for; the others are drawn dashed. */
  made: readonly WidgetSize[]
  onSize: (size: WidgetSize) => void
  children: (size: WidgetSize) => ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(WIDEST / BOX)
  const [drag, setDrag] = useState<{ w: number; h: number; corner: Corner } | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setScale(Math.min(WIDEST, el.clientWidth) / BOX)
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  const toCells = (w: number, h: number) => nearestWidgetSize((w + GAP) / STEP, (h + GAP) / STEP)
  const live = drag ? toCells(drag.w, drag.h) : size
  const [cols, rows] = WIDGET_SPAN[live]
  const missing = !made.includes(live)

  const onDown = (corner: Corner, e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.currentTarget.focus()
    const grip = e.currentTarget
    try {
      grip.setPointerCapture(e.pointerId)
    } catch {
      // The drag still follows the moves the handle hears.
    }
    const [c0, r0] = WIDGET_SPAN[size]
    const w0 = px(c0)
    const h0 = px(r0)
    const x0 = e.clientX
    const y0 = e.clientY
    let at = { w: w0, h: h0 }
    let shown = size
    const move = (ev: globalThis.PointerEvent) => {
      // Out of the widget is what grows it, whichever corner is held.
      at = {
        w: clamp(w0 + (corner.side * (ev.clientX - x0)) / scale, CELL * 0.6, SIDE),
        h: clamp(h0 + (corner.rise * (ev.clientY - y0)) / scale, CELL * 0.6, SIDE),
      }
      setDrag({ ...at, corner })
      const next = toCells(at.w, at.h)
      if (next !== shown) {
        shown = next
        tick()
      }
    }
    const end = (ev: globalThis.PointerEvent) => {
      grip.removeEventListener("pointermove", move)
      grip.removeEventListener("pointerup", end)
      grip.removeEventListener("pointercancel", end)
      setDrag(null)
      const next = toCells(at.w, at.h)
      if (ev.type === "pointerup" && next !== size) onSize(next)
    }
    grip.addEventListener("pointermove", move)
    grip.addEventListener("pointerup", end)
    grip.addEventListener("pointercancel", end)
  }
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const [c, r] = WIDGET_SPAN[size]
    const to: Record<string, [number, number]> = {
      ArrowRight: [c + 2, r],
      ArrowLeft: [c - 2, r],
      ArrowDown: [c, r + 2],
      ArrowUp: [c, r - 2],
    }
    if (!to[e.key]) return
    e.preventDefault()
    const next = nearestWidgetSize(clamp(to[e.key][0], 2, 4), clamp(to[e.key][1], 2, 4))
    if (next !== size) onSize(next)
  }

  return (
    <div ref={box} className="w-full select-none">
      <div className="relative mx-auto" style={{ width: BOX * scale, height: BOX * scale }}>
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{ width: BOX, height: BOX, transform: `scale(${scale})` }}
        >
          <svg
            aria-hidden
            className="pointer-events-none absolute inset-0 text-border"
            width={BOX}
            height={BOX}
          >
            <rect
              x={0.5}
              y={0.5}
              width={BOX - 1}
              height={BOX - 1}
              rx={30}
              fill="none"
              stroke="currentColor"
            />
            {Array.from({ length: CELLS - 1 }, (_, n) => n + 1).map((i) => (
              <g key={i} stroke="currentColor">
                <line x1={i * STEP} x2={i * STEP} y1={0} y2={BOX} />
                <line y1={i * STEP} y2={i * STEP} x1={0} x2={BOX} />
              </g>
            ))}
          </svg>
          {Array.from({ length: 16 }, (_, i) => {
            const c = i % 4,
              r = Math.floor(i / 4)
            return (
              <button
                key={i}
                type="button"
                tabIndex={-1}
                aria-hidden
                data-cell={`${c + 1}x${r + 1}`}
                onClick={() => {
                  const next = reaching(c + 1, r + 1)
                  if (next !== size) onSize(next)
                }}
                className="absolute"
                style={{
                  left: (c + 1) * STEP,
                  top: (r + 1) * STEP,
                  width: STEP,
                  height: STEP,
                }}
              />
            )
          })}
          <div
            data-widget-size={live}
            className={cn(
              "pointer-events-none absolute overflow-hidden rounded-[26px]",
              // While dragged the box itself is the widget growing; what it shows is the nearest size.
              drag
                ? "bg-card ring-1 ring-border"
                : "transition-[width,height,opacity] duration-200 motion-reduce:transition-none",
              missing && "opacity-60",
            )}
            style={{ left: AT, top: AT, width: drag?.w ?? px(cols), height: drag?.h ?? px(rows) }}
          >
            {children(live)}
          </div>
          {missing && (
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute rounded-[26px] border-2 border-dashed border-muted-foreground/60",
                !drag && "transition-[width,height] duration-200 motion-reduce:transition-none",
              )}
              style={{ left: AT, top: AT, width: drag?.w ?? px(cols), height: drag?.h ?? px(rows) }}
            />
          )}
        </div>
        <div
          className={cn(
            "pointer-events-none absolute",
            !drag && "transition-[width,height] duration-200 motion-reduce:transition-none",
          )}
          style={{
            left: AT * scale,
            top: AT * scale,
            width: (drag?.w ?? px(cols)) * scale,
            height: (drag?.h ?? px(rows)) * scale,
          }}
        >
          <CornerBrackets
            radius={26 * scale}
            label={`Resize, ${live.replace("x", "×")}`}
            held={drag?.corner}
            onDown={onDown}
            onKey={onKey}
          />
        </div>
      </div>
    </div>
  )
}
