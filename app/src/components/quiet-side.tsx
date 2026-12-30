/**
 * The quiet sidebar: one list of titles. A row has its title and, only while something is going on,
 * one mark; everything else a thread has to say is in the thread. A desktop docks it, a tablet's rail
 * opens it, and a phone draws it as its menu. Storybook only: the live app draws `sidebar.tsx`.
 * `docs/specs/sidebar.md` holds what each moment shows.
 */
import { ChevronDownIcon, CircleAlertIcon, ListIcon, SearchIcon, SquarePenIcon } from "lucide-react"
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { faceState, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { PlaceMark } from "./place-mark"
import { HUB_PLACES } from "./places"
import { found, quietList, STATE_WORDS, type QuietThread } from "./quiet-side-data"
import { ICON_BUTTON, ON, PlacesFoot, ROW, SidePanel } from "./quiet-side-places"
import { SearchField } from "./search-field"
import { OverPanel } from "./sidebar-roster"
import type { QuietSide } from "./use-quiet-side"

const RECENT = ["scout", "courier", "atlas"]

/** The one mark a row may have. Only what needs the reader has a colour. */
function Mark({ state }: { state: QuietThread["state"] }) {
  if (state === "waiting") return <span aria-hidden className="mx-1 size-2 rounded-full bg-info" />
  if (state === "failed")
    return <CircleAlertIcon aria-hidden className="size-4 text-destructive-ink" />
  if (state === "working")
    return (
      <span
        aria-hidden
        className="mx-px size-3.5 rounded-full border-[1.5px] border-foreground/15 border-t-foreground/55 motion-safe:animate-spin motion-safe:[animation-duration:1.6s]"
      />
    )
  return null
}

const STRONG: QuietThread["state"][] = ["waiting", "failed", "news"]

function ThreadRow({
  thread,
  current,
  onOpen,
}: {
  thread: QuietThread
  current: boolean
  onOpen: () => void
}) {
  const { state, title, bot } = thread
  const words = STATE_WORDS[state]
  return (
    <button
      type="button"
      data-thread={thread.id}
      title={words ? `${title}: ${words}` : title}
      aria-current={current ? "page" : undefined}
      onClick={onOpen}
      className={cn(ROW, current && ON)}
    >
      {bot && <CoinFace coin={bot} size={20} cue={false} />}
      <span className={cn("min-w-0 flex-1 truncate", STRONG.includes(state) && "font-semibold")}>
        {title}
      </span>
      {words && <span className="sr-only">, {words}</span>}
      <Mark state={state} />
    </button>
  )
}

function ThreadList({ side, onLeave }: { side: QuietSide; onLeave?: () => void }) {
  const { live, rest, more } = quietList(side.threads, side.current)
  const row = (thread: QuietThread) => (
    <ThreadRow
      key={thread.id}
      thread={thread}
      current={thread.id === side.current}
      onOpen={() => {
        side.open(thread.id)
        onLeave?.()
      }}
    />
  )
  const place = (id: "chat" | "threads", name: string, quiet?: boolean) => (
    <button
      type="button"
      aria-current={side.place === id ? "page" : undefined}
      onClick={() => {
        side.go(id)
        onLeave?.()
      }}
      className={cn(ROW, quiet && "text-muted-foreground", side.place === id && ON)}
    >
      {name}
    </button>
  )
  return (
    <>
      {place("chat", side.lineup ? "Bots" : "Chat")}
      {live.length > 0 && <div className="mt-3 flex flex-col">{live.map(row)}</div>}
      {(rest.length > 0 || more) && (
        <div className="mt-3 flex flex-col">
          {rest.map(row)}
          {more && place("threads", "All threads", true)}
        </div>
      )}
    </>
  )
}

interface Result {
  id: string
  title: string
  what: string
  pick: () => void
}

/** The field and what it finds: places, threads and bots by name, and the words as a new thread. */
function useFind(side: QuietSide, first: string, after?: () => void) {
  const list = useId()
  const [query, setQuery] = useState(first)
  const [at, setAt] = useState(0)
  const words = query.trim()
  const change = (next: string) => {
    setQuery(next)
    setAt(0)
  }
  const results: Result[] = !words
    ? []
    : [
        ...found(
          [
            ...side.threads.map((t) => ({
              id: t.id,
              title: t.title,
              what: t.bot?.name ?? "",
              pick: () => side.open(t.id),
            })),
            ...HUB_PLACES.map((p) => ({
              id: `place-${p.id}`,
              title: p.name,
              what: "Place",
              pick: () => side.go(p.id),
            })),
            ...side.bots
              .filter((bot) => side.lineup || bot.id !== side.bot.id)
              .map((bot: Bot) => ({
                id: `bot-${bot.id}`,
                title: bot.name,
                what: "Bot",
                pick: () => side.pick(bot),
              })),
          ],
          words,
          6,
        ),
        { id: "new", title: `New thread “${words}”`, what: "", pick: () => side.start(words) },
      ]
  const pick = (one: Result) => {
    change("")
    one.pick()
    after?.()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || !results.length) return
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
    if (!step && e.key !== "Enter") return
    e.preventDefault()
    if (step) setAt((at + step + results.length) % results.length)
    else pick(results[at])
  }
  const field = (
    <SearchField
      value={query}
      onChange={change}
      label="Find or start"
      autoFocus
      onKeyDown={onKeyDown}
      className="flex-1"
      finds={{ id: list, open: !!words, active: words ? `${list}-${at}` : undefined }}
    />
  )
  const rows = words ? (
    <div id={list} role="listbox" aria-label="Results" className="flex flex-col">
      {results.map((one, i) => (
        <button
          key={one.id}
          id={`${list}-${i}`}
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={i === at}
          onPointerMove={() => i !== at && setAt(i)}
          // The field keeps its caret, so a phone's keyboard stays up until the pick lands.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => pick(one)}
          className={cn(ROW, "hover:bg-transparent", i === at && "bg-accent hover:bg-accent")}
        >
          <span className="min-w-0 flex-1 truncate">{one.title}</span>
          {one.what && <span className="text-xs text-muted-foreground">{one.what}</span>}
        </button>
      ))}
    </div>
  ) : null
  return { field, rows }
}

/** Ctrl K or ⌘ K, from anywhere on the page. */
function useFindKey(act: () => void) {
  const latest = useRef(act)
  useEffect(() => {
    latest.current = act
  })
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return
      e.preventDefault()
      latest.current()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [])
}

function BotFace({ side, size }: { side: QuietSide; size: number }) {
  return (
    <span className="relative inline-flex shrink-0">
      <CoinFace coin={side.bot} state={faceState(side.bot)} size={size} cue={false} />
      {side.others.length > 0 && (
        <span
          aria-hidden
          className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-info ring-2 ring-sidebar"
        />
      )}
    </span>
  )
}

const botLabel = ({ bot, others, away }: QuietSide) =>
  `${bot.name}${away ? ", offline" : ""}. ${
    others.length ? `${others.map((one) => one.name).join(", ")} waiting. ` : ""
  }Switch bots`

/** Roster over the sidebar, or beside the rail, and what closes it. */
function RosterOver({ side, beside }: { side: QuietSide; beside?: boolean }) {
  const { roster, setRoster } = side
  useEffect(() => {
    if (!roster) return
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      setRoster(false)
    }
    document.addEventListener("keydown", key, true)
    return () => document.removeEventListener("keydown", key, true)
  }, [roster, setRoster])
  if (!roster) return null
  return (
    <>
      <button
        type="button"
        aria-label="Close the bot list"
        tabIndex={-1}
        onClick={() => setRoster(false)}
        className={cn("inset-0 z-20 cursor-default", beside ? "fixed" : "absolute")}
      />
      <OverPanel
        bots={side.bots}
        current={side.bot}
        recent={RECENT.filter((id) => id !== side.bot.id)}
        onClose={() => setRoster(false)}
        onPick={side.pick}
        side={beside}
      />
    </>
  )
}

/** The bot, Search and New; the field takes their place while it is in use. */
function Head({
  side,
  field,
  finding,
  onFind,
  onNew,
}: {
  side: QuietSide
  field: ReactNode
  finding: boolean
  onFind: (on: boolean) => void
  onNew: () => void
}) {
  if (finding)
    return (
      <div
        className="flex"
        onKeyDown={(e) => {
          if (e.key !== "Escape") return
          e.stopPropagation()
          onFind(false)
        }}
      >
        {field}
      </div>
    )
  return (
    <div className="flex items-center">
      {side.lineup ? (
        <span className="flex-1 px-3 text-lg font-bold tracking-tight">Gots</span>
      ) : (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={side.roster}
          aria-label={botLabel(side)}
          onClick={() => side.setRoster(true)}
          className={cn(ROW, "min-w-0 flex-1 gap-2.5 px-2")}
        >
          <BotFace side={side} size={28} />
          <span className="truncate text-[15px] font-semibold">{side.bot.name}</span>
          {side.away ? (
            <span className="text-xs text-muted-foreground">Offline</span>
          ) : (
            <ChevronDownIcon aria-hidden className="-ml-1 size-4 shrink-0 text-muted-foreground" />
          )}
        </button>
      )}
      <button
        type="button"
        aria-label="Search"
        title="Search"
        onClick={() => onFind(true)}
        className={ICON_BUTTON}
      >
        <SearchIcon aria-hidden className="size-5" />
      </button>
      <button
        type="button"
        aria-label="New thread"
        title="New thread"
        onClick={onNew}
        className={ICON_BUTTON}
      >
        <SquarePenIcon aria-hidden className="size-5" />
      </button>
    </div>
  )
}

/** The whole sidebar as a column: docked on a desktop, and the phone's menu with `phone`. */
export function QuietColumn({
  side,
  phone,
  startFind = "",
  startPlaces,
  onLeave,
}: {
  side: QuietSide
  phone?: boolean
  startFind?: string
  startPlaces?: "more" | "edit"
  /** Closes the phone's menu once a page is picked in it. */
  onLeave?: () => void
}) {
  const [finding, setFinding] = useState(!!startFind)
  const { field, rows } = useFind(side, startFind, () => {
    setFinding(false)
    onLeave?.()
  })
  useFindKey(() => setFinding(true))
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-2 pt-3" inert={side.roster}>
        <Head
          side={side}
          field={field}
          finding={finding}
          onFind={setFinding}
          onNew={() => {
            side.start("New thread")
            onLeave?.()
          }}
        />
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3"
        inert={side.roster}
      >
        {(finding && rows) || <ThreadList side={side} onLeave={onLeave} />}
      </div>
      <div className="flex shrink-0 items-center justify-between px-2 pb-2" inert={side.roster}>
        {phone ? (
          // The places are the dock's on a phone.
          <>
            <button type="button" className={cn(ROW, "w-auto text-muted-foreground")}>
              Settings
            </button>
            <button type="button" className={cn(ROW, "w-auto text-muted-foreground")}>
              Usage
            </button>
          </>
        ) : (
          <PlacesFoot
            current={side.place}
            home={side.lineup ? "Bots" : "Chat"}
            side="top"
            start={startPlaces}
            onGo={side.go}
          />
        )}
      </div>
      <RosterOver side={side} />
    </div>
  )
}

export function QuietSidebar(props: {
  side: QuietSide
  startFind?: string
  startPlaces?: "more" | "edit"
}) {
  return (
    <aside
      aria-label="Sidebar"
      className="flex h-full w-66 shrink-0 flex-col border-r border-border bg-sidebar"
    >
      <QuietColumn {...props} />
    </aside>
  )
}

/** The tablet's rail: the bot, Chat, the list as a panel, New, and the places at the foot. */
export function QuietRail({
  side,
  startOpen,
  startFind = "",
  startPlaces,
}: {
  side: QuietSide
  startOpen?: boolean
  startFind?: string
  startPlaces?: "more" | "edit"
}) {
  const [open, setOpen] = useState(!!startOpen || !!startFind)
  const shut = () => setOpen(false)
  const { field, rows } = useFind(side, startFind, shut)
  useFindKey(() => setOpen(true))
  const waiting = side.threads.some((t) => t.state === "waiting" || t.state === "failed")
  const home = side.lineup ? "Bots" : "Chat"
  return (
    <div className="relative z-30 h-full shrink-0">
      <nav
        aria-label="Sidebar"
        className="flex h-full w-20 flex-col items-center gap-1 overflow-y-auto border-r border-border bg-sidebar py-3"
      >
        {!side.lineup && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={side.roster}
            aria-label={botLabel(side)}
            onClick={() => side.setRoster(!side.roster)}
            className="mb-3 grid size-11 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <BotFace side={side} size={36} />
          </button>
        )}
        <button
          type="button"
          title={home}
          aria-label={home}
          aria-current={side.place === "chat" ? "page" : undefined}
          onClick={() => side.go("chat")}
          className={cn(ICON_BUTTON, side.place === "chat" && ON)}
        >
          <PlaceMark id="chat" size={20} />
        </button>
        <SidePanel
          label={waiting ? "Threads, some need you" : "Threads"}
          face={
            <>
              <ListIcon aria-hidden className="size-5" />
              {waiting && (
                <span
                  aria-hidden
                  className="absolute top-2 right-2 size-2.5 rounded-full bg-info ring-2 ring-sidebar"
                />
              )}
            </>
          }
          on={side.current !== undefined}
          open={open}
          onOpen={setOpen}
          side="right"
        >
          <div className="flex shrink-0 pb-1.5">{field}</div>
          {rows ?? <ThreadList side={side} onLeave={shut} />}
        </SidePanel>
        <button
          type="button"
          title="New thread"
          aria-label="New thread"
          onClick={() => side.start("New thread")}
          className={ICON_BUTTON}
        >
          <SquarePenIcon aria-hidden className="size-5" />
        </button>
        <span className="flex-1" />
        <PlacesFoot
          current={side.place}
          home={home}
          side="right"
          start={startPlaces}
          onGo={side.go}
        />
      </nav>
      <RosterOver side={side} beside />
    </div>
  )
}
