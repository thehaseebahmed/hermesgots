/**
 * Search's panel: one field, the row that narrows by bot and by kind, and the one list under it. It
 * lies over the page it was opened on. A phone's fills the screen with the field at the foot, where
 * the thumb and the keyboard are; a wider screen's is a card, with a look at the found thing beside
 * the list on a desktop. What it finds is handed in, so the app and its stories draw the same panel.
 */
import { Dialog } from "@base-ui/react/dialog"
import { ArrowLeftIcon } from "lucide-react"
import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react"

import {
  cutShort,
  hitsOf,
  narrowed,
  rowId,
  wordsOf,
  type Answer,
  type Cut,
  type Destination,
  type Findable,
  type Found,
  type Hit,
  type Narrowing,
} from "@/lib/search"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { FloatButton } from "./float-button"
import { FootFade, useHeight } from "./floating-foot"
import { STILL_LAYER, useOverlayOpen } from "./overlay"
import { useDevice } from "./responsive"
import { SearchField } from "./search-field"
import {
  Before,
  BotPicks,
  GoRow,
  GroupHead,
  HitRow,
  Key,
  KindPicks,
  Nothing,
  Peek,
  PickDivider,
  PickRow,
  Unheard,
} from "./search-parts"
import { Skeleton } from "./skeleton"
import { useSteady } from "./use-steady"

/** How many rows a group draws: past it the words typed say too little to be worth scrolling. */
const MOST = 40
const NO_CUT: readonly Cut[] = []

/** The layer: a phone's whole screen, or a wider screen's card under the top edge. */
export function SearchLayer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const device = useDevice()
  const wide = device === "phone" ? undefined : device === "desktop" ? "card-and-look" : "card"
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const { open, closing, onOpenChange } = useOverlayOpen(onClose)
  return (
    <div ref={setFrame} data-closing={closing || undefined} className="contents">
      <Dialog.Root open={open} modal onOpenChange={onOpenChange}>
        <Dialog.Portal
          container={frame}
          keepMounted
          data-closing={closing || undefined}
          className="contents"
        >
          <Dialog.Backdrop
            forceRender
            className="m-scrim absolute inset-0 z-30 overflow-hidden overscroll-contain bg-black/32"
          />
          <Dialog.Viewport
            {...STILL_LAYER}
            className={cn(
              "absolute inset-0 z-30 overflow-hidden overscroll-contain",
              wide && "flex items-start justify-center pt-[calc(var(--safe-top)+4.5rem)]",
            )}
          >
            <Dialog.Popup
              aria-label="Search"
              aria-modal="true"
              initialFocus={true}
              className={cn(
                "m-card relative flex flex-col outline-none",
                wide
                  ? "max-h-[min(680px,calc(100%-2rem))] overflow-hidden rounded-[26px] bg-popover shadow-xl ring-1 ring-border"
                  : "size-full bg-background",
                wide === "card" && "w-[640px]",
                wide === "card-and-look" && "w-[940px]",
              )}
            >
              {children}
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}

const LIST = "search-found"

export function Search({
  bots,
  found,
  answers,
  cut = NO_CUT,
  offline,
  last,
  asked,
  startRow = 0,
  query,
  onQuery,
  narrowing,
  onNarrow,
  onClose,
  onOpen,
  onGo,
  onAsk,
}: {
  /** The bots searched. */
  bots: Bot[]
  found: Found
  answers: Record<string, Answer>
  /** What a host holds more of than it answered. */
  cut?: readonly Cut[]
  /** This device has no network, which is why no host answers. */
  offline?: boolean
  /** What was open last, and what was asked before, for a field with nothing in it. */
  last: Findable[]
  asked: readonly string[]
  /** The row the arrow keys start on. */
  startRow?: number
  query: string
  onQuery: (query: string) => void
  narrowing: Narrowing
  onNarrow: (next: Narrowing) => void
  onClose: () => void
  /** `found` is whether its words were found inside, for a chat to open at them. */
  onOpen: (thing: Findable, found: boolean) => void
  onGo: (to: Destination) => void
  onAsk: (bot: Bot) => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const desktop = device === "desktop"
  const faces = bots.length > 1
  const words = useMemo(() => wordsOf(query), [query])
  const list = useRef<HTMLDivElement>(null)
  const [foot, footHeight] = useHeight()
  const [row, setRow] = useState<{ query: string; at?: number; id?: string }>({
    query,
    at: startRow,
  })

  const picked = Boolean(narrowing.bot || narrowing.kind)
  const go = picked ? [] : found.go
  const named = narrowed(found.named, narrowing)
  const inside = narrowed(useSteady(found.inside, words.join(" ")), narrowing)
  const hits = [...named.slice(0, MOST), ...inside.slice(0, MOST)]
  const looking = bots.some(
    (b) => answers[b.id] === "asking" && (!narrowing.bot || narrowing.bot === b.id),
  )
  // What the arrow keys walk, top to bottom. The first row is stood on whenever the words change; the one
  // stood on is held by its name, so a host's answer landing above it doesn't move the reader.
  const ids = [...go.map((d) => d.id), ...hits.map((h) => h.thing.id)]
  const stood = row.query === query ? (row.id ? ids.indexOf(row.id) : (row.at ?? 0)) : 0
  const at = Math.max(0, Math.min(stood, ids.length - 1))
  const listed = words.length > 0 && (ids.length > 0 || looking)
  // A finger needs no lit row; the keys do.
  const active = desktop && words.length ? ids[at] : undefined
  const looked = hits.find((h) => h.thing.id === active)
  const stand = (index: number) => {
    setRow({ query, id: ids[index] })
    document.getElementById(rowId(ids[index]))?.scrollIntoView?.({ block: "nearest" })
  }
  const over = desktop
    ? (id: string) => {
        if (id !== ids[at]) setRow({ query, id })
      }
    : undefined
  const enter = () => {
    const id = ids[at]
    const to = go.find((d) => d.id === id)
    if (to) return onGo(to)
    const hit = hits.find((h) => h.thing.id === id)
    if (hit) onOpen(hit.thing, hit.count > 0)
  }

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const by = e.key === "ArrowDown" ? 1 : -1
      if (ids.length) stand((at + by + ids.length) % ids.length)
    } else if (e.key === "Enter" && ids.length) {
      e.preventDefault()
      enter()
    } else if (e.altKey && /^Digit[1-9]$/.test(e.code) && faces) {
      // The keys that switch bots in Roster pick one here.
      const bot = bots[Number(e.code.slice(5)) - 1]
      if (!bot) return
      e.preventDefault()
      onNarrow({ ...narrowing, bot: narrowing.bot === bot.id ? undefined : bot.id })
    } else if (e.key === "Backspace" && !query && picked) onNarrow({})
  }

  const field = (
    <SearchField
      value={query}
      onChange={onQuery}
      label={faces ? "Search or go anywhere" : `Search ${bots[0].name}`}
      onKeyDown={onKeyDown}
      autoFocus
      finds={{ id: LIST, open: listed, active: active && rowId(active) }}
      className={
        phone
          ? "h-12 bg-background shadow-sm dark:bg-background"
          : "h-16 rounded-none border-0 bg-transparent px-2 ring-0! dark:bg-transparent [&_input]:text-lg"
      }
    />
  )
  const picks = { found, value: narrowing, onChange: onNarrow }
  const who = words.length > 0 && faces && <BotPicks bots={bots} answers={answers} {...picks} />
  const what = hitsOf(found).length > 0 && <KindPicks {...picks} />

  const asks = bots.find((b) => b.id === narrowing.bot) ?? bots[0]
  const rows = (from: Hit[]) =>
    from
      .slice(0, MOST)
      .map((hit) => (
        <HitRow
          key={hit.thing.id}
          hit={hit}
          words={words}
          faces={faces}
          active={active === hit.thing.id}
          onOpen={() => onOpen(hit.thing, hit.count > 0)}
          onOver={over && (() => over(hit.thing.id))}
        />
      ))
  const results = !words.length ? (
    <Before
      faces={faces}
      last={last}
      asked={asked}
      onOpen={(thing) => onOpen(thing, false)}
      onWords={onQuery}
    />
  ) : !listed ? (
    <>
      <Nothing
        query={query.trim()}
        narrowing={narrowing}
        asks={asks}
        onWiden={() => onNarrow({})}
        onAsk={() => onAsk(asks)}
      />
      <Unheard bots={bots} answers={answers} offline={offline} />
    </>
  ) : (
    <>
      <div id={LIST} role="listbox" aria-label="Found" aria-busy={looking}>
        {go.map((to) => (
          <GoRow
            key={`${to.what}-${to.id}`}
            to={to}
            words={words}
            active={active === to.id}
            onOpen={() => onGo(to)}
            onOver={over && (() => over(to.id))}
          />
        ))}
        {named.length > 0 && (
          <div role="group" aria-label="Names">
            <GroupHead>Names</GroupHead>
            {rows(named)}
            <More of={named.length} />
          </div>
        )}
        {(inside.length > 0 || looking) && (
          <div role="group" aria-label="Inside">
            <GroupHead>Inside</GroupHead>
            {rows(inside)}
            <More of={inside.length} cut={!looking && cutShort(cut, narrowing)} />
          </div>
        )}
      </div>
      {looking && <Skeleton count={inside.length ? 1 : 3} label="Looking inside…" />}
      {!looking && <Unheard bots={bots} answers={answers} offline={offline} />}
    </>
  )

  if (phone)
    return (
      <>
        <div
          ref={list}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-[calc(var(--safe-top)+8px)]"
          style={{ paddingBottom: footHeight + 8 }}
        >
          {/* A short list stands by the thumb, not at the far end of the screen. */}
          <div className="flex min-h-full flex-col justify-end">{results}</div>
        </div>
        <div
          ref={foot}
          className="absolute inset-x-0 bottom-0 z-10 px-3 pb-[max(12px,var(--safe-bottom))]"
        >
          <FootFade className="-top-6 from-75%" />
          {(who || what) && (
            <PickRow label="Narrow" className="-mx-3 px-3 pb-2">
              {who}
              {who && what && <PickDivider />}
              {what}
            </PickRow>
          )}
          <div className="flex items-center gap-2">
            <FloatButton aria-label="Close search" onClick={onClose}>
              <ArrowLeftIcon />
            </FloatButton>
            {field}
          </div>
        </div>
      </>
    )
  const beside = desktop && Boolean(looked)
  return (
    <>
      <div className="shrink-0 border-b border-border">
        <div className="flex items-center pr-3">
          <div className="min-w-0 flex-1">{field}</div>
          {who && (
            <PickRow label="Whose" className="max-w-[45%] shrink-0">
              {who}
            </PickRow>
          )}
          {desktop && (
            <span className="pl-3">
              <Key>Esc</Key>
            </span>
          )}
        </div>
        {what && (
          <PickRow label="What" className="px-3.5 pb-2.5">
            {what}
          </PickRow>
        )}
      </div>
      <div className="flex min-h-0 flex-1">
        <div ref={list} className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-2 pt-0">
          {results}
        </div>
        {beside && looked && (
          <div className="flex w-[360px] shrink-0 flex-col border-l border-border bg-background/60">
            <Peek
              key={looked.thing.id}
              hit={looked}
              words={words}
              onOpen={() => onOpen(looked.thing, looked.count > 0)}
            />
          </div>
        )}
      </div>
    </>
  )
}

/** What a group holds past the rows it draws. */
function More({ of, cut }: { of: number; cut?: boolean }) {
  if (of <= MOST && !cut) return null
  return (
    <p className="px-2.5 py-2 text-sm text-muted-foreground">
      {cut ? "There’s more. Another word finds it." : `${of - MOST} more. Another word finds them.`}
    </p>
  )
}
