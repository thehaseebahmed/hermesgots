/**
 * The redesigned sidebar: the bot's day, in the form each screen has room for. A desktop reads it as
 * a column, a tablet as marks on the rail that open beside it, and a phone as its menu with what
 * waits docked over the foot, under the thumb. Storybook only: the live app draws `sidebar.tsx`.
 * `docs/specs/sidebar.md` holds what each moment shows.
 */
import { Popover } from "@base-ui/react/popover"
import {
  ChevronRightIcon,
  ChevronsUpDownIcon,
  LayoutGridIcon,
  SearchIcon,
  SettingsIcon,
} from "lucide-react"
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react"

import { cn } from "@/lib/utils"
import { faceState, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { GotsHead, RAIL_NAME } from "./mark"
import { PlaceIcon } from "./places-navigation"
import { AskDeck } from "./side-day-ask"
import { askOrder, clock, DAY_PLACES, dayLine, NOW, type DayItem } from "./side-day-data"
import { FindField, FindResults, useFind, type Find } from "./side-day-find"
import { DayLine } from "./side-day-line"
import { DayMark } from "./side-day-mark"
import { PlaceTiles } from "./side-day-places"
import { NewChatButton } from "./sidebar"
import { OverPanel } from "./sidebar-roster"
import { TimeLeft } from "./sidebar-threads"
import { UsageButton } from "./usage-parts"
import type { SideDay } from "./use-side-day"
import "./side-day.css"

const RECENT = ["scout", "courier", "atlas"]
/** The most waiting bots the card draws before it counts them. */
const FACES = 3

/** Who else needs the reader, as their faces: at most three, then how many more. */
function OtherFaces({ others }: { others: Bot[] }) {
  if (!others.length) return null
  const more = others.length - FACES
  return (
    <span aria-hidden className="flex shrink-0 items-center">
      {others.slice(0, FACES).map((bot) => (
        <span key={bot.id} className="-ml-2 inline-flex rounded-full bg-sidebar p-0.5">
          <CoinFace coin={bot} state={faceState(bot)} size={24} cue={false} />
        </span>
      ))}
      {more > 0 && <span className="ml-0.5 text-xs font-semibold text-info-ink">+{more}</span>}
    </span>
  )
}

function DayHead({ side }: { side: SideDay }) {
  const { bot, others, roster, away } = side
  if (side.lineup) return <GotsHead onHome={() => side.go("chat")} />
  const names = others.map((one) => one.name).join(", ")
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={roster}
      aria-label={`${bot.name}, ${away ? "offline" : "online"}. ${names ? `Also waiting: ${names}. ` : ""}Switch bots`}
      onClick={() => side.setRoster(!roster)}
      className="flex h-14 w-full items-center gap-3 rounded-2xl px-2 text-left hover:bg-accent"
    >
      <CoinFace coin={bot} state={faceState(bot)} size={44} cue={false} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{bot.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {away ? "Offline" : bot.host}
        </span>
      </span>
      <OtherFaces others={others} />
      <ChevronsUpDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** Roster over the sidebar, or beside the rail, and what closes it. */
function RosterOver({ side, beside }: { side: SideDay; beside?: boolean }) {
  const close = () => side.setRoster(false)
  useEffect(() => {
    if (!side.roster) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      side.setRoster(false)
    }
    document.addEventListener("keydown", key, true)
    return () => document.removeEventListener("keydown", key, true)
  })
  if (!side.roster) return null
  return (
    <>
      <button
        type="button"
        aria-label="Close the bot list"
        tabIndex={-1}
        onClick={close}
        className={cn("inset-0 z-20 cursor-default", beside ? "fixed" : "absolute")}
      />
      <OverPanel
        bots={side.bots}
        current={side.bot}
        recent={RECENT.filter((id) => id !== side.bot.id)}
        onClose={close}
        onPick={side.pick}
        side={beside}
      />
    </>
  )
}

/** Ctrl K or ⌘ K, from anywhere on the page. */
function useFindKey(act: () => void) {
  const latest = useRef(act)
  useEffect(() => {
    latest.current = act
  })
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return
      e.preventDefault()
      latest.current()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [])
}

/** What the field's results do to the sidebar, and `after` on whatever holds it. */
function useSideFind(side: SideDay, first?: string, after?: () => void) {
  const then =
    <A extends unknown[]>(act: (...args: A) => void) =>
    (...args: A) => {
      act(...args)
      after?.()
    }
  return useFind(
    side.day,
    side.lineup ? [] : side.bots.filter((bot) => bot.id !== side.bot.id),
    {
      onPlace: then(side.go),
      onThread: then(side.open),
      onBot: side.pick,
      onStart: then(side.start),
    },
    first,
  )
}

const FOOT_BUTTON =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"

function SettingsButton() {
  return (
    <button type="button" aria-label="Settings" className={FOOT_BUTTON}>
      <SettingsIcon aria-hidden className="size-5" />
    </button>
  )
}

/** Settings and Usage, then the field, which takes their room while it is in use. */
function DayFoot({
  find,
  inputRef,
  onNew,
}: {
  find: Find
  inputRef: RefObject<HTMLInputElement | null>
  onNew: (kind: "chat" | "session") => void
}) {
  const [typing, setTyping] = useState(false)
  const wide = typing || find.finding
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border px-3 py-2">
      <div
        inert={wide}
        className={cn(
          "-mr-2 grid transition-[grid-template-columns,margin,opacity] duration-[var(--dur-short4)] ease-[var(--ease-emphasized-decelerate)] motion-reduce:transition-none",
          wide ? "grid-cols-[0fr] opacity-0" : "mr-0 grid-cols-[1fr]",
        )}
      >
        <div className="flex min-w-0 overflow-hidden">
          <SettingsButton />
          <UsageButton />
        </div>
      </div>
      <div
        className="min-w-0 flex-1"
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
      >
        <FindField find={find} inputRef={inputRef} />
      </div>
      <NewChatButton onNewThread={() => onNew("chat")} onNewCode={() => onNew("session")} />
    </div>
  )
}

/** The day as a column: the docked sidebar, and the phone's menu with `phone`. */
export function DayColumn({
  side,
  phone,
  startFind,
  startUnfolded,
  onLeave,
}: {
  side: SideDay
  phone?: boolean
  startFind?: string
  startUnfolded?: boolean
  /** Closes the phone's menu once a page is picked in it. */
  onLeave?: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const find = useSideFind(side, startFind, onLeave)
  useFindKey(() => field.current?.focus())
  const open = (id: string) => {
    side.open(id)
    onLeave?.()
  }
  const deck = (
    <AskDeck
      waits={side.day.waits}
      away={side.away}
      toward={phone ? "up" : "down"}
      onOpen={open}
      onAnswer={side.answer}
      className={cn("px-3", phone ? "pt-1 pb-3" : "pt-2 pb-1")}
    />
  )
  const line = (
    <div className="day-scroll px-3 py-2">
      <DayLine
        key={side.bot.id}
        day={side.day}
        current={side.current}
        fresh={side.fresh}
        away={!!side.away}
        startUnfolded={startUnfolded}
        onOpen={open}
        onDone={side.done}
      />
    </div>
  )
  return (
    <div className="day-side relative flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3 pt-3" inert={side.roster}>
        <DayHead side={side} />
      </div>
      <div className="day-body" inert={side.roster}>
        {find.finding ? (
          <FindResults find={find} className="day-scroll" />
        ) : (
          <>
            {!phone && (
              <div className="shrink-0 px-2 pt-2">
                <PlaceTiles
                  current={side.place}
                  places={side.places}
                  away={!!side.away}
                  onGo={side.go}
                />
              </div>
            )}
            {!phone && deck}
            {line}
            {phone && deck}
          </>
        )}
      </div>
      <DayFoot
        find={find}
        inputRef={field}
        onNew={(kind) => {
          side.start(kind === "chat" ? "New thread" : "New code session", kind)
          onLeave?.()
        }}
      />
      <RosterOver side={side} />
    </div>
  )
}

/** The docked sidebar, wider where the window has the room. */
export function DaySidebar(props: { side: SideDay; startFind?: string; startUnfolded?: boolean }) {
  return (
    <aside
      aria-label="Sidebar"
      className="flex h-full w-80 shrink-0 flex-col border-r border-border bg-sidebar 2xl:w-[360px]"
    >
      <DayColumn {...props} />
    </aside>
  )
}

/** One stop on the rail, and what opens beside it: on a press, or a mouse or the keyboard resting. */
function Peek({
  label,
  className,
  face,
  host,
  hover,
  open,
  onOpen,
  bare,
  children,
}: {
  label: string
  className?: string
  face: ReactNode
  host: HTMLElement | null
  hover?: boolean
  open: boolean
  onOpen: (open: boolean) => void
  /** Draws no panel of its own round the content, which is a card already. */
  bare?: boolean
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  return (
    <Popover.Root open={open} onOpenChange={onOpen}>
      <Popover.Trigger
        aria-label={label}
        openOnHover={hover}
        delay={350}
        closeDelay={250}
        className={cn(
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          className,
          open && "bg-accent",
        )}
      >
        {face}
      </Popover.Trigger>
      <Popover.Portal container={host}>
        <Popover.Positioner
          side="right"
          align="start"
          sideOffset={20}
          collisionPadding={8}
          positionMethod="fixed"
          className="z-40"
        >
          <Popover.Popup
            ref={panel}
            aria-label={label}
            // The panel takes the focus rather than its first button, but for a field to type in.
            initialFocus={() => panel.current?.querySelector("input") ?? panel.current}
            className={cn(
              "m-menu flex max-h-[var(--available-height)] w-80 flex-col rounded-3xl text-popover-foreground shadow-xl transition-opacity duration-[var(--dur-short3)] outline-none data-ending-style:opacity-0",
              !bare && "overflow-hidden bg-popover ring-1 ring-border",
            )}
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

const STOP =
  "relative flex h-13 w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-medium whitespace-nowrap text-muted-foreground tabular-nums hover:bg-accent"

const RAIL_TONE: Partial<Record<DayItem["state"], string>> = {
  news: "text-info-ink",
  failed: "text-destructive-ink",
  working: "text-(--hub-fg)",
}

/** What a stop on the rail holds: its rows with their whole words, each the way into its page. */
function StopRows({ items, onOpen }: { items: DayItem[]; onOpen: (id: string) => void }) {
  return (
    <div className="flex flex-col p-1.5">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onOpen(item.id)}
          className="flex min-h-14 items-center gap-3 rounded-2xl px-2 text-left hover:bg-accent"
        >
          <DayMark item={item} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{item.title}</span>
            <span
              className={cn(
                "block truncate text-xs",
                item.state === "failed" ? "text-destructive-ink" : "text-muted-foreground",
              )}
            >
              {item.steps && item.state === "working"
                ? `Step ${item.steps.at} of ${item.steps.of} · `
                : ""}
              {item.line}
            </span>
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">{clock(item.at)}</span>
          <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      ))}
    </div>
  )
}

/**
 * The tablet's rail: the pinned places, then the day as marks, each opening beside the rail what the
 * sidebar would show in its row. The clock between them opens the whole line.
 */
export function DayRail({
  side,
  start,
  startFind,
}: {
  side: SideDay
  /** The stop a story opens at. */
  start?: string
  startFind?: string
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [peek, setPeek] = useState(start)
  const { day, away, place, places, bot } = side
  const { fresh, moving, later } = dayLine(day.items, side.current)
  const shut = () => setPeek(undefined)
  const find = useSideFind(side, startFind, shut)
  useFindKey(() => setPeek("find"))
  const stop = (id: string) => ({
    host,
    open: peek === id,
    onOpen: (open: boolean) => setPeek((now) => (open ? id : now === id ? undefined : now)),
  })
  const show = (id: string) => {
    side.open(id)
    shut()
  }
  const next = askOrder(day.waits).at(0)
  const waiting = day.waits.length
  // One stop for all that finished, wearing the mark of a failure where there is one.
  const loudest = fresh.find((i) => i.state === "failed") ?? fresh[0]
  const inMore = place !== null && !places.quick.includes(place)
  const mark = (item: DayItem) => (
    <Peek
      key={item.id}
      {...stop(item.id)}
      hover
      label={`${item.title}: ${item.line}`}
      className={cn(STOP, RAIL_TONE[item.state], item.id === side.fresh && "day-arrive")}
      face={
        <>
          <DayMark item={item} />
          {item.state === "working" && item.steps
            ? `${item.steps.at}/${item.steps.of}`
            : clock(item.at)}
        </>
      }
    >
      <StopRows items={[item]} onOpen={show} />
    </Peek>
  )
  return (
    <div className="relative z-30 h-full shrink-0">
      <nav
        aria-label="Sidebar"
        className="day-rail flex h-full w-20 flex-col items-center border-r border-border bg-sidebar py-3"
      >
        <button
          type="button"
          aria-haspopup={side.lineup ? undefined : "dialog"}
          aria-expanded={side.lineup ? undefined : side.roster}
          aria-label={
            side.lineup
              ? "Gots, go to Bots"
              : `${bot.name}. ${side.others.length ? `${side.others.length} other bots need you. ` : ""}Switch bots`
          }
          onClick={() => (side.lineup ? side.go("chat") : side.setRoster(!side.roster))}
          className={cn(
            "relative mb-2 grid size-12 shrink-0 place-items-center rounded-full",
            side.roster && "ring-2 ring-(--hub)",
          )}
        >
          {side.lineup ? (
            RAIL_NAME
          ) : (
            <CoinFace coin={bot} state={faceState(bot)} size={44} cue={false} />
          )}
          {side.others.length > 0 && !side.roster && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-info px-1 text-xs font-semibold text-background ring-2 ring-sidebar"
            >
              {side.others.length}
            </span>
          )}
        </button>

        <div className="flex shrink-0 flex-col items-center">
          {places.quick.map((id) => {
            const line = away ? undefined : DAY_PLACES[id as keyof typeof DAY_PLACES]
            const name = places.nameOf(id)
            return (
              <button
                key={id}
                type="button"
                title={name}
                aria-label={line ? `${name}: ${line.line}` : name}
                aria-current={id === place ? "page" : undefined}
                onClick={() => side.go(id)}
                className={cn(
                  "grid h-11 w-14 place-items-center rounded-2xl",
                  id === place
                    ? "bg-(--hub-soft) text-(--hub-fg)"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <PlaceIcon id={id} line={line} />
              </button>
            )
          })}
          <Peek
            {...stop("places")}
            label={inMore && place ? `All places, ${places.nameOf(place)} is open` : "All places"}
            className={cn(
              "grid h-11 w-14 place-items-center rounded-2xl",
              inMore ? "bg-(--hub-soft) text-(--hub-fg)" : "text-muted-foreground hover:bg-accent",
            )}
            face={
              inMore && place ? (
                <PlaceIcon id={place} />
              ) : (
                <LayoutGridIcon aria-hidden className="size-5" />
              )
            }
          >
            <div className="p-2">
              <PlaceTiles
                all
                current={place}
                places={places}
                away={!!away}
                onGo={(id) => {
                  side.go(id)
                  shut()
                }}
              />
            </div>
          </Peek>
        </div>

        <div
          role="group"
          aria-label="Today"
          className="mt-2 flex min-h-0 w-full flex-1 [scrollbar-width:none] flex-col items-center gap-0.5 overflow-y-auto overscroll-contain border-t border-border pt-2 [&::-webkit-scrollbar]:hidden"
        >
          {next && (
            <Peek
              {...stop("asks")}
              bare
              label={`${waiting} waiting on you. ${next.title}`}
              className={cn(STOP, "text-info-ink")}
              face={
                <>
                  <span className="grid size-8 place-items-center rounded-full bg-info text-sm font-bold text-background">
                    {waiting}
                  </span>
                  {next.endsAt !== undefined && !away ? (
                    <TimeLeft key={next.endsAt} endsAt={next.endsAt} />
                  ) : (
                    "Needs you"
                  )}
                </>
              }
            >
              <AskDeck waits={day.waits} away={away} onOpen={show} onAnswer={side.answer} />
            </Peek>
          )}
          {fresh.length === 1 && mark(fresh[0])}
          {fresh.length > 1 && (
            <Peek
              {...stop("fresh")}
              hover
              label={`${fresh.length} finished`}
              className={cn(STOP, RAIL_TONE[loudest.state])}
              face={
                <>
                  <DayMark item={loudest} />
                  {fresh.length} new
                </>
              }
            >
              <StopRows items={fresh} onOpen={show} />
            </Peek>
          )}
          {moving.map(mark)}
          <Peek
            {...stop("day")}
            label="The whole day"
            className="sticky bottom-0 z-10 flex h-11 w-16 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-sidebar text-xs font-semibold text-(--hub-fg) tabular-nums hover:bg-accent"
            face={
              <>
                <span
                  aria-hidden
                  className={cn("size-1.5 rounded-full bg-(--hub)", !away && "day-now")}
                />
                {clock(NOW)}
              </>
            }
          >
            <div className="overflow-y-auto overscroll-contain p-2">
              <DayLine
                day={day}
                current={side.current}
                fresh={side.fresh}
                away={!!away}
                onOpen={show}
                onDone={side.done}
              />
            </div>
          </Peek>
          <div className="day-rail-next">{later.slice(0, 1).map(mark)}</div>
        </div>

        <div className="flex shrink-0 flex-col items-center border-t border-border pt-2">
          <NewChatButton
            onNewThread={() => side.start("New thread", "chat")}
            onNewCode={() => side.start("New code session", "session")}
          />
          <Peek
            {...stop("find")}
            label="Find or start"
            className={FOOT_BUTTON}
            face={<SearchIcon aria-hidden className="size-5" />}
          >
            {find.finding && <FindResults find={find} className="min-h-0 overflow-y-auto" />}
            <div className={cn("p-2", find.finding && "border-t border-border")}>
              <FindField find={find} autoFocus />
            </div>
          </Peek>
          <UsageButton />
          <SettingsButton />
        </div>
      </nav>
      <div ref={setHost} />
      <RosterOver side={side} beside />
    </div>
  )
}
