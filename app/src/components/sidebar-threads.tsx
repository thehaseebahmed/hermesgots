/**
 * The threads under the sidebar's places, for the docked sidebar and the phone's menu alike: Pinned,
 * then Today by what you do next. Needs you, Working and Later stand open; what is idle or done today
 * folds into one row, which wears the news dot while one of them is unread.
 *
 * A wait wears the time its prompt has left, the soonest first, or nothing where the host waits
 * without limit. One nobody answered in time stays in Needs you until its thread is opened: a blocked
 * command offers Ask again, while a question the bot answered for itself only says so. An idle row is
 * marked done in place, on hover on a wide screen and with a swipe right on a phone, since a swipe
 * left closes the menu.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, HistoryIcon } from "lucide-react"
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react"

import { Spinner } from "@/components/ui/spinner"
import { getSettings, saveSettings } from "@/lib/device-settings"
import { cn } from "@/lib/utils"
import { timeLeft } from "@/lib/wait-text"
import { FacedKind } from "./faced-kind"
import { useDevice } from "./responsive"
import { DONE_SHOWN, KIND_ICON, todayGroups, type LaterRow, type Thread } from "./threads-data"
import { play } from "@/lib/sounds"

export interface SidebarThreadsProps {
  rows: Thread[]
  /** Today's routines still to run, listed under what is moving. */
  later?: LaterRow[]
  current?: string
  onOpen: (t: Thread) => void
  /** A routine still to run: opens that routine's own page. */
  onLater?: (r: LaterRow) => void
  /** Resolves or archives an idle thread; what it answers takes that back. */
  onDone?: (t: Thread) => () => void
  /** Has the bot ask again for a command that timed out. */
  onAskAgain?: (t: Thread) => void
}

/** The list as the app draws it: whether Today's fold is open is this device's to remember. */
export function SidebarThreads(props: SidebarThreadsProps) {
  const unfolded = useLiveQuery(async () => (await getSettings()).todayUnfolded === true)
  return (
    <ThreadSideList
      {...props}
      unfolded={unfolded}
      onFold={(open) => void saveSettings({ todayUnfolded: open })}
    />
  )
}

export function ThreadSideList({
  rows,
  current,
  later = [],
  unfolded = false,
  onFold,
  onOpen,
  onLater,
  onDone,
  onAskAgain,
}: SidebarThreadsProps & { unfolded?: boolean; onFold?: (open: boolean) => void }) {
  // A pinned thread stands in its own group: the day's groups leave it out, so no thread is drawn twice.
  const { need, working, idle, done } = todayGroups(rows.filter((r) => !r.pinned))
  const pinned = rows.filter((r) => r.pinned)
  const [allDone, setAllDone] = useState(false)
  const [swiped, setSwiped] = useState<string>()
  const [undo, setUndo] = useState<{ id: string; take: () => void }>()
  const folded = idle.length + done.length

  const row = (r: Thread, more?: Partial<RowProps>) => (
    <ThreadLine
      key={r.id}
      row={r}
      current={r.id === current}
      onOpen={() => onOpen(r)}
      onAskAgain={onAskAgain && (() => onAskAgain(r))}
      {...more}
    />
  )
  const finish = (r: Thread) => {
    if (!onDone) return
    setSwiped(undefined)
    setUndo({ id: r.id, take: onDone(r) })
  }

  return (
    <div className="flex flex-col gap-2">
      {pinned.length > 0 && <Group name="Pinned">{pinned.map((r) => row(r))}</Group>}
      <h3 className="px-3 pt-3 pb-1 text-[13px] font-semibold text-foreground">Today</h3>
      {need.length > 0 && (
        <Group name="Needs you" urgent>
          {need.map((r) => row(r))}
        </Group>
      )}
      {working.length > 0 && (
        <Group name="Working" note={`${working.length}`}>
          {working.map((r) => row(r))}
        </Group>
      )}
      {later.length > 0 && (
        <Group name="Later" note={later[0].time}>
          {later.map((r) => (
            <LaterLine key={r.id} row={r} onOpen={() => onLater?.(r)} />
          ))}
        </Group>
      )}
      {folded > 0 && (
        <section aria-label="Idle and done" className="flex flex-col gap-1">
          <button
            type="button"
            aria-expanded={unfolded}
            onClick={() => onFold?.(!unfolded)}
            className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-[13px] font-semibold text-muted-foreground hover:bg-accent"
          >
            <span className="flex-1">
              {[idle.length && `${idle.length} idle`, done.length && `${done.length} done`]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {!unfolded && idle.some((r) => r.unread) && <NewsDot />}
            {unfolded ? (
              <ChevronUpIcon aria-hidden className="size-4 shrink-0" />
            ) : (
              <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
            )}
          </button>
          {unfolded && (
            <>
              {idle.map((r) =>
                row(
                  r,
                  onDone && {
                    onDone: () => finish(r),
                    swiped: swiped === r.id,
                    onSwipe: (on) => setSwiped(on ? r.id : undefined),
                  },
                ),
              )}
              {(allDone ? done : done.slice(0, DONE_SHOWN)).map((r) => row(r, { closed: true }))}
              {done.length > DONE_SHOWN && (
                <button
                  type="button"
                  aria-expanded={allDone}
                  onClick={() => setAllDone(!allDone)}
                  className="mx-3 flex min-h-11 items-center justify-center rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
                >
                  {allDone ? "Show less" : "Show more"}
                </button>
              )}
            </>
          )}
        </section>
      )}
      {!need.length && !working.length && !later.length && !folded && !pinned.length && (
        <p className="px-3 py-2 text-sm text-muted-foreground">Nothing here yet</p>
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

function Group({
  name,
  note,
  urgent,
  children,
}: {
  name: string
  note?: string
  urgent?: boolean
  children: ReactNode
}) {
  return (
    <section aria-label={name} className="flex flex-col gap-1">
      <h3
        className={cn(
          "flex justify-between px-3 pt-2 pb-1 text-[13px] font-semibold",
          urgent ? "text-info-ink" : "text-muted-foreground",
        )}
      >
        {name}
        {note && <span className="font-normal">{note}</span>}
      </h3>
      {children}
    </section>
  )
}

export function NewsDot({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Unread"
      className={cn("size-2 shrink-0 rounded-full bg-info", className)}
    />
  )
}

/** How long a prompt still waits, moved on when its words change. */
export function TimeLeft({ endsAt }: { endsAt: number }) {
  const [now, setNow] = useState(() => Date.now())
  const { words, next } = timeLeft(endsAt - now)
  useEffect(() => {
    if (next === undefined) return
    const timer = setTimeout(() => setNow(Date.now()), next)
    return () => clearTimeout(timer)
  }, [now, next])
  return (
    <span className="shrink-0 text-xs whitespace-nowrap text-info-ink tabular-nums">{words}</span>
  )
}

const LINE = "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left"

interface RowProps {
  row: Thread
  current?: boolean
  /** Resolved or archived today. */
  closed?: boolean
  onOpen: () => void
  onAskAgain?: () => void
  onDone?: () => void
  swiped?: boolean
  onSwipe?: (on: boolean) => void
}

function ThreadLine(props: RowProps) {
  const { row, current, closed, onOpen, onAskAgain, onDone } = props
  const phone = useDevice() === "phone"
  const waiting = row.state === "waiting" && !row.ranOut
  const working = row.state === "working"
  const Icon = KIND_ICON[row.kind]
  const body = (
    <>
      {row.bot ? (
        <FacedKind bot={row.bot} icon={Icon} waiting={waiting} />
      ) : (
        <span
          className={cn(
            "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
            waiting
              ? "bg-info/12 text-info-ink"
              : working
                ? "bg-(--hub-soft) text-(--hub-fg)"
                : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span
          className={cn("block truncate text-sm", row.unread ? "font-semibold" : "font-medium")}
        >
          {row.title}
        </span>
        <span
          className={cn(
            "block truncate text-xs",
            waiting ? "text-info-ink" : "text-muted-foreground",
          )}
        >
          {(row.state === "waiting" && row.reason) || row.line || row.when}
        </span>
      </span>
      {waiting && row.endsAt !== undefined && <TimeLeft key={row.endsAt} endsAt={row.endsAt} />}
      {working && <Spinner aria-label="Working" className="shrink-0 text-(--hub)" />}
      {!working && row.unread && (
        <NewsDot
          className={cn(onDone && !phone && "group-focus-within:invisible group-hover:invisible")}
        />
      )}
      {closed && (
        <CheckIcon aria-label="Done" className="size-3.5 shrink-0 text-muted-foreground" />
      )}
    </>
  )
  const page = current ? ("page" as const) : undefined

  if (onDone && phone) return <SwipeLine {...props} onDone={onDone} body={body} page={page} />
  if (onDone)
    return (
      <div className="group relative">
        <button
          type="button"
          aria-current={page}
          onClick={onOpen}
          className={cn(LINE, "hover:bg-accent", current && "bg-accent")}
        >
          {body}
        </button>
        <span className="absolute inset-y-0 right-1 flex items-center rounded-r-xl bg-linear-to-l from-accent from-75% to-transparent pl-6 opacity-0 transition-opacity duration-[var(--dur-short2)] group-focus-within:opacity-100 group-hover:opacity-100">
          <button
            type="button"
            aria-label={`Mark ${row.title} done`}
            onClick={onDone}
            className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-background/60 hover:text-foreground"
          >
            <CheckIcon aria-hidden className="size-4" />
          </button>
        </span>
      </div>
    )
  const line = (
    <button
      type="button"
      aria-current={page}
      onClick={onOpen}
      className={cn(LINE, "min-w-0 hover:bg-accent", current && "bg-accent")}
    >
      {body}
    </button>
  )
  if (row.ranOut !== "approval" || !onAskAgain) return line
  return (
    <div className="flex items-center gap-1">
      {line}
      <button
        type="button"
        aria-label={`Ask again: ${row.title}`}
        onClick={onAskAgain}
        className="inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-xs font-semibold whitespace-nowrap text-info-ink hover:bg-accent"
      >
        Ask again
      </button>
    </div>
  )
}

/** How far a row slides to stand clear of the Done under it. */
const SWIPE = 72

/** An idle row on a phone: a swipe right uncovers Done, and a tap on a swiped row closes it. */
export function SwipeLine({
  row,
  current,
  onOpen,
  onDone,
  swiped,
  onSwipe,
  body,
  page,
  className,
}: Omit<RowProps, "row"> & {
  row: Pick<Thread, "title">
  onDone: () => void
  body: ReactNode
  page?: "page"
  className?: string
}) {
  const [drag, setDrag] = useState<number>()
  const start = useRef<{ x: number; y: number }>(undefined)
  // A mouse sends a click after its drag; a finger does not.
  const dragged = useRef(false)
  const from = swiped ? SWIPE : 0
  const offset = drag ?? from
  const drop = () => {
    start.current = undefined
    setDrag(undefined)
  }
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (!start.current) return
    const dx = e.clientX - start.current.x
    if (drag === undefined) {
      if (Math.abs(dx) < 8) return
      // Up or down is the list's scroll, and left on a closed row is the menu's own swipe shut.
      if (Math.abs(e.clientY - start.current.y) > Math.abs(dx) || (dx < 0 && !swiped)) return drop()
      e.currentTarget.setPointerCapture(e.pointerId)
      dragged.current = true
    }
    setDrag(Math.max(0, Math.min(SWIPE, from + dx)))
  }
  return (
    <div className="relative overflow-hidden rounded-xl">
      <button
        type="button"
        aria-label={`Mark ${row.title} done`}
        onClick={onDone}
        style={{ width: SWIPE }}
        className={cn(
          "absolute inset-y-0 left-0 flex flex-col items-center justify-center gap-0.5 bg-(--hub) text-[11px] font-medium text-background",
          offset === 0 && "opacity-0",
        )}
      >
        <CheckIcon aria-hidden className="size-4" />
        Done
      </button>
      <button
        type="button"
        aria-current={page}
        onPointerDown={(e) => {
          dragged.current = false
          start.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={move}
        onPointerCancel={drop}
        onPointerUp={() => {
          if (drag !== undefined) {
            const on = drag > SWIPE / 2
            if (on !== Boolean(swiped)) play("swipe")
            onSwipe?.(on)
          }
          drop()
        }}
        onClick={() => {
          if (dragged.current) return
          if (swiped) onSwipe?.(false)
          else onOpen()
        }}
        style={{ transform: `translateX(${offset}px)` }}
        className={cn(
          LINE,
          className,
          "relative touch-pan-y",
          current ? "bg-accent" : "bg-sidebar",
          drag === undefined &&
            "transition-transform duration-[var(--dur-medium1)] ease-[var(--ease-emphasized-decelerate)] motion-reduce:transition-none",
        )}
      >
        {body}
      </button>
    </div>
  )
}

function LaterLine({ row, onOpen }: { row: LaterRow; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={cn(LINE, "hover:bg-accent")}>
      {row.bot ? (
        <FacedKind bot={row.bot} icon={HistoryIcon} />
      ) : (
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <HistoryIcon className="size-3.5" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{row.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {row.time} · {row.line}
        </span>
      </span>
    </button>
  )
}

const UNDO_MS = 5_000

/** What Done did, with Undo, at the list's foot for five seconds. */
export function UndoBar({ onUndo, onGone }: { onUndo: () => void; onGone: () => void }) {
  const gone = useRef(onGone)
  useEffect(() => {
    gone.current = onGone
  })
  useEffect(() => {
    const timer = setTimeout(() => gone.current(), UNDO_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div
      role="status"
      className="sticky bottom-0 z-10 mt-1 flex min-h-12 items-center gap-2 rounded-full bg-foreground pr-1 pl-4 text-sm text-background shadow-lg"
    >
      <span className="flex-1 truncate">Marked done</span>
      <button
        type="button"
        data-sound="undo"
        onClick={onUndo}
        className="inline-flex min-h-11 items-center rounded-full px-3 font-semibold hover:bg-background/15"
      >
        Undo
      </button>
    </div>
  )
}
