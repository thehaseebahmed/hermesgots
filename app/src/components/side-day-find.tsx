/**
 * One field that finds a thing or starts it. As the reader types, the day gives way to the places,
 * threads and bots that match, the best one nearest the field; the words themselves are always on
 * offer as a new thread, so nothing typed is a dead end.
 */
import { CodeXmlIcon, MessageSquarePlusIcon } from "lucide-react"
import { useId, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { PlaceMark } from "./place-mark"
import { HUB_PLACES, type PlaceId } from "./places"
import { SearchField } from "./search-field"
import { clock, DAY_ICON, found, matchAt, type Day } from "./side-day-data"
import { faceState } from "./bots"

export interface FindDoes {
  onPlace: (id: PlaceId) => void
  onThread: (id: string) => void
  onBot: (bot: Bot) => void
  onStart: (words: string, kind: "chat" | "session") => void
}

interface Result {
  id: string
  title: string
  /** What it is, at the row's end. */
  what: string
  icon: ReactNode
  start?: boolean
  pick: () => void
}

/** The most of each kind, so the results never outgrow the day they stand in for. */
const MOST = { places: 3, threads: 4, bots: 2 }

function resultsFor(query: string, day: Day, bots: Bot[], does: FindDoes): Result[] {
  const words = query.trim()
  if (!words) return []
  const threads = [
    ...day.waits.map((w) => ({ ...w, what: "Needs you" })),
    ...day.items.map((i) => ({ ...i, what: i.state === "working" ? "Working" : clock(i.at) })),
    ...day.pins.map((p) => ({ ...p, what: "Pinned" })),
  ]
  const matches: Result[] = [
    ...found(
      HUB_PLACES.map((p) => ({ ...p, title: p.name })),
      words,
      MOST.places,
    ).map((p) => ({
      id: `place-${p.id}`,
      title: p.title,
      what: "Place",
      icon: <PlaceMark id={p.id} size={18} />,
      pick: () => does.onPlace(p.id),
    })),
    ...found(threads, words, MOST.threads).map((t) => {
      const Icon = DAY_ICON[t.kind]
      return {
        id: `thread-${t.id}`,
        title: t.title,
        what: t.what,
        icon: t.bot ? (
          <CoinFace coin={t.bot} size={24} cue={false} />
        ) : (
          <Icon aria-hidden className="size-[18px]" />
        ),
        pick: () => does.onThread(t.id),
      }
    }),
    ...found(
      bots.map((bot) => ({ bot, title: bot.name })),
      words,
      MOST.bots,
    ).map(({ bot }) => ({
      id: `bot-${bot.id}`,
      title: bot.name,
      what: "Bot",
      icon: <CoinFace coin={bot} state={faceState(bot)} size={24} cue={false} />,
      pick: () => does.onBot(bot),
    })),
  ]
  const start = (kind: "chat" | "session", what: string, icon: ReactNode): Result => ({
    id: `start-${kind}`,
    title: words,
    what,
    icon,
    start: true,
    pick: () => does.onStart(words, kind),
  })
  return [
    ...matches,
    start("chat", "New thread", <MessageSquarePlusIcon aria-hidden className="size-[18px]" />),
    start("session", "New code session", <CodeXmlIcon aria-hidden className="size-[18px]" />),
  ]
}

/** The field's state: its words, what they find, and the result the arrow keys stand on. */
// oxlint-disable-next-line react/only-export-components
export function useFind(day: Day, bots: Bot[], does: FindDoes, first = "") {
  const list = useId()
  const [query, setQuery] = useState(first)
  const [at, setAt] = useState(0)
  const change = (words: string) => {
    setQuery(words)
    setAt(0)
  }
  const results = resultsFor(query, day, bots, does)
  const pick = (one: Result) => {
    change("")
    one.pick()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === "Escape") {
      if (query) e.stopPropagation()
      change("")
      if (!query) e.currentTarget.blur()
      return
    }
    if (!results.length) return
    // The list grows up from the field, so up goes on to the next best.
    const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0
    if (step) {
      e.preventDefault()
      setAt((at + step + results.length) % results.length)
    } else if (e.key === "Enter") {
      e.preventDefault()
      pick(results[at])
    }
  }
  return { list, query, change, results, at, setAt, pick, onKeyDown, finding: !!query.trim() }
}

export type Find = ReturnType<typeof useFind>

export function FindField({
  find,
  inputRef,
  autoFocus,
}: {
  find: Find
  inputRef?: RefObject<HTMLInputElement | null>
  autoFocus?: boolean
}) {
  return (
    <SearchField
      value={find.query}
      onChange={find.change}
      label="Find or start"
      inputRef={inputRef}
      autoFocus={autoFocus}
      onKeyDown={find.onKeyDown}
      finds={{
        id: find.list,
        open: find.finding,
        active: find.finding ? `${find.list}-${find.at}` : undefined,
      }}
    />
  )
}

function Matched({ title, query }: { title: string; query: string }) {
  const hit = matchAt(title, query)
  if (!hit) return title
  return (
    <>
      {title.slice(0, hit[0])}
      <span className="font-bold text-(--hub-fg)">{title.slice(...hit)}</span>
      {title.slice(hit[1])}
    </>
  )
}

/** What the words find, growing up from the field under it. */
export function FindResults({ find, className }: { find: Find; className?: string }) {
  return (
    <div
      id={find.list}
      role="listbox"
      aria-label="Results"
      className={cn("flex flex-col-reverse gap-0.5 p-2", className)}
    >
      {find.results.map((one, i) => (
        <button
          key={one.id}
          id={`${find.list}-${i}`}
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={i === find.at}
          onPointerMove={() => i !== find.at && find.setAt(i)}
          // The field keeps its caret, so a phone's keyboard stays up until the pick lands.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => find.pick(one)}
          className={cn(
            "flex min-h-12 w-full shrink-0 items-center gap-3 rounded-xl px-3 text-left",
            i === find.at && "bg-(--hub-soft)",
          )}
        >
          <span
            className={cn(
              "grid size-6 shrink-0 place-items-center",
              one.start ? "text-(--hub-fg)" : "text-muted-foreground",
            )}
          >
            {one.icon}
          </span>
          {one.start ? (
            <span className="min-w-0 flex-1 truncate text-sm">
              <span className="font-medium">{one.what}</span>
              <span className="text-muted-foreground"> “{one.title}”</span>
            </span>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                <Matched title={one.title} query={find.query} />
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {one.what}
              </span>
            </>
          )}
        </button>
      ))}
    </div>
  )
}
