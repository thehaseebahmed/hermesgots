/**
 * The bot's day on one line, top to bottom in time: what finished and was read folds into one row,
 * then what is new or failed, what is moving, now, and what comes later. The line itself says which
 * side of now a row is on: drawn before it, running in the bot's colour through what is moving,
 * dashed after it.
 */
import { CheckIcon, ChevronDownIcon, PinIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { HUB_CLASS, hubStyle } from "./coin"
import { useDevice } from "./responsive"
import { DayMark } from "./side-day-mark"
import { clock, dayLine, NOW, type Day, type DayItem } from "./side-day-data"
import { NewsDot, SwipeLine, UndoBar } from "./sidebar-threads"

type Stretch = "past" | "live" | "ahead"

const STRETCH: Record<Stretch, string> = {
  past: "w-0.5 bg-border",
  live: "w-0.5 day-flow",
  ahead: "border-l-2 border-dotted border-foreground/25",
}

/** The line above and below a row's mark, meeting its neighbours' at the row's edges. */
function Spine({ above, below }: { above?: Stretch; below?: Stretch }) {
  const at = "absolute left-[65px] h-[calc(50%-18px)]"
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {above && <span className={cn(at, "top-0", STRETCH[above])} />}
      {below && <span className={cn(at, "bottom-0", STRETCH[below])} />}
    </span>
  )
}

const ROW =
  "relative flex min-h-12 w-full items-center gap-2.5 rounded-xl px-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"

function Time({ children }: { children?: ReactNode }) {
  return (
    <span className="w-8 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
      {children}
    </span>
  )
}

const LINE_TONE: Partial<Record<DayItem["state"], string>> = {
  failed: "text-destructive-ink",
  news: "text-info-ink",
}

interface RowProps {
  item: DayItem
  current?: boolean
  fresh?: boolean
  above?: Stretch
  below?: Stretch
  onOpen: () => void
  onDone?: () => void
  swiped?: boolean
  onSwipe?: (on: boolean) => void
}

function DayRow({ item, current, fresh, above, below, onOpen, onDone, swiped, onSwipe }: RowProps) {
  const phone = useDevice() === "phone"
  const { state, steps, title } = item
  const page = current ? ("page" as const) : undefined
  const body = (
    <>
      <Spine above={above} below={below} />
      <Time>{clock(item.at)}</Time>
      <DayMark item={item} />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-sm",
            state === "news" ? "font-semibold" : "font-medium",
            (state === "done" || state === "paused") && "text-muted-foreground",
          )}
        >
          {title}
        </span>
        <span className={cn("block truncate text-xs", LINE_TONE[state] ?? "text-muted-foreground")}>
          {steps && state === "working" && `${steps.at}/${steps.of} · `}
          {item.line}
        </span>
      </span>
      {state === "news" && (
        <NewsDot
          className={cn(
            "mr-1",
            onDone && !phone && "group-focus-within:invisible group-hover:invisible",
          )}
        />
      )}
    </>
  )
  const tint = item.bot && { className: HUB_CLASS, style: hubStyle(item.bot.face.hue) }
  const row = cn(ROW, phone && "min-h-13", fresh && "day-arrive")
  if (onDone && phone)
    return (
      <div data-day-item={item.id} {...tint}>
        <SwipeLine
          row={item}
          current={current}
          onOpen={onOpen}
          onDone={onDone}
          swiped={swiped}
          onSwipe={onSwipe}
          body={body}
          page={page}
          className={row}
        />
      </div>
    )
  return (
    <div data-day-item={item.id} {...tint} className={cn("group relative", tint?.className)}>
      <button
        type="button"
        aria-current={page}
        onClick={onOpen}
        className={cn(row, "hover:bg-accent", current && "bg-(--hub-soft) hover:bg-(--hub-soft)")}
      >
        {body}
      </button>
      {onDone && (
        <button
          type="button"
          aria-label={`Mark ${title} done`}
          onClick={onDone}
          className="absolute top-1/2 right-0.5 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-accent text-muted-foreground opacity-0 transition-opacity duration-[var(--dur-short2)] group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground"
        >
          <CheckIcon aria-hidden className="size-4" />
        </button>
      )}
    </div>
  )
}

/** Where the day has got to: the clock in the bot's colour, and a line across to the edge. */
function NowRow({ away, live, ahead }: { away?: boolean; live: boolean; ahead: boolean }) {
  return (
    <div className="relative flex h-8 items-center gap-2.5 px-2">
      <span aria-hidden className="pointer-events-none absolute inset-0">
        {live && <span className={cn("absolute top-0 left-[65px] h-2", STRETCH.live)} />}
        {ahead && <span className={cn("absolute bottom-0 left-[65px] h-2", STRETCH.ahead)} />}
      </span>
      <span className="w-8 shrink-0 text-right text-xs font-semibold text-(--hub-fg) tabular-nums">
        <span className="sr-only">Now, </span>
        {clock(NOW)}
      </span>
      <span aria-hidden className="grid w-8 shrink-0 place-items-center">
        <span className={cn("size-2.5 rounded-full bg-(--hub)", !away && "day-now")} />
      </span>
      <span aria-hidden className="h-px flex-1 bg-(--hub)/40" />
    </div>
  )
}

export function DayLine({
  day,
  current,
  fresh,
  away,
  startUnfolded = false,
  onOpen,
  onDone,
}: {
  day: Day
  current?: string
  /** The row an answer or a new thread has just put on the line. */
  fresh?: string
  away?: boolean
  startUnfolded?: boolean
  onOpen: (id: string) => void
  /** Folds a finished row away; what it answers takes that back. */
  onDone?: (id: string) => () => void
}) {
  const [unfolded, setUnfolded] = useState(startUnfolded)
  const [swiped, setSwiped] = useState<string>()
  const [undo, setUndo] = useState<{ id: string; take: () => void }>()
  const { folded, fresh: finished, moving, later } = dayLine(day.items, current)
  const before = [...(unfolded ? folded : []), ...finished]
  const live: Stretch = away ? "past" : "live"
  const finish = (id: string) => {
    if (!onDone) return
    setSwiped(undefined)
    setUndo({ id, take: onDone(id) })
  }
  const row = (item: DayItem, above?: Stretch, below?: Stretch) => (
    <DayRow
      key={item.id}
      item={item}
      current={item.id === current}
      fresh={item.id === fresh}
      above={above}
      below={below}
      onOpen={() => onOpen(item.id)}
      {...(item.state === "news" &&
        onDone && {
          onDone: () => finish(item.id),
          swiped: swiped === item.id,
          onSwipe: (on: boolean) => setSwiped(on ? item.id : undefined),
        })}
    />
  )
  return (
    <div className="flex flex-col">
      <h3 className="sr-only">Today</h3>
      {folded.length > 0 && (
        <button
          type="button"
          aria-expanded={unfolded}
          onClick={() => setUnfolded(!unfolded)}
          className={cn(ROW, "min-h-11 hover:bg-accent")}
        >
          <span aria-hidden className={cn("absolute bottom-0 left-[65px] h-2", STRETCH.past)} />
          <Time>{clock(folded[0].at)}</Time>
          <span className="grid w-8 shrink-0 place-items-center">
            <span className="grid size-6 place-items-center rounded-full bg-foreground/6 text-xs font-semibold text-muted-foreground tabular-nums">
              {folded.length}
            </span>
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground">
            done earlier
          </span>
          <ChevronDownIcon
            aria-hidden
            className={cn(
              "mr-1 size-4 shrink-0 text-muted-foreground transition-transform duration-[var(--dur-short4)] motion-reduce:transition-none",
              unfolded && "-scale-y-100",
            )}
          />
        </button>
      )}
      {before.map((item, i) => row(item, i || folded.length ? "past" : undefined, "past"))}
      {moving.map((item, i) =>
        row(item, i ? live : before.length || folded.length ? "past" : undefined, live),
      )}
      <NowRow away={away} live={!away && moving.length > 0} ahead={later.length > 0} />
      {later.map((item, i) => row(item, "ahead", i < later.length - 1 ? "ahead" : undefined))}
      {!day.items.length && !day.pins.length && !day.waits.length && (
        <p className="py-2 pr-2 pl-[92px] text-sm text-muted-foreground">
          Threads and routines show up here
        </p>
      )}
      {day.pins.length > 0 && (
        <section aria-label="Pinned" className="mt-3 flex flex-col border-t border-border pt-2">
          {day.pins.map((pin) => (
            <button
              key={pin.id}
              type="button"
              aria-current={pin.id === current ? "page" : undefined}
              onClick={() => onOpen(pin.id)}
              className={cn(
                ROW,
                "min-h-11 hover:bg-accent",
                pin.id === current && "bg-(--hub-soft) hover:bg-(--hub-soft)",
              )}
            >
              <PinIcon aria-hidden className="ml-3 size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{pin.title}</span>
            </button>
          ))}
        </section>
      )}
      {undo && (
        <UndoBar
          key={undo.id}
          onUndo={() => {
            undo.take()
            setUndo(undefined)
          }}
          onGone={() => setUndo(undefined)}
        />
      )}
    </div>
  )
}
