/**
 * Search's own parts: the words lit in the colour of the bot that said them, the row that narrows by
 * bot and by kind, a found row, and the look at one before it opens.
 */
import {
  ArrowRightIcon,
  CornerDownLeftIcon,
  HistoryIcon,
  SearchXIcon,
  Settings2Icon,
} from "lucide-react"
import { useEffect, useRef, type ReactNode } from "react"

import {
  hitsOf,
  lineOf,
  litRanges,
  narrowed,
  rowId,
  sayer,
  unheard,
  type Answer,
  type Destination,
  type Findable,
  type Found,
  type Hit,
  type Narrowing,
  type SearchKind,
  type Unheard as Why,
} from "@/lib/search"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { HUB_CLASS, hubStyle } from "./coin"
import { CoinFace } from "./coin-face"
import { lightWords } from "./lit-words"
import { DESTINATION_ICONS, SEARCH_KINDS } from "./search-kinds"
import { Button } from "./ui/button"
import { EmptyState } from "./work-marks"

/** A text with the typed words lit, in the colour of the bot the text belongs to. */
export function Lit({ text, words }: { text: string; words: readonly string[] }) {
  const parts: ReactNode[] = []
  let from = 0
  for (const [a, b] of litRanges(text, words)) {
    parts.push(
      text.slice(from, a),
      <mark
        key={a}
        className="rounded-[4px] bg-(--hub-soft) box-decoration-clone px-0.5 font-semibold text-(--hub-fg)"
      >
        {text.slice(a, b)}
      </mark>,
    )
    from = b
  }
  return (
    <>
      {parts}
      {text.slice(from)}
    </>
  )
}

// ---------------------------------------------------------------------------------------------
// Narrowing: who, then what
// ---------------------------------------------------------------------------------------------

/**
 * A bot in the narrowing row. Its ring turns while its host is still looking, it greys when the host
 * is away, and once the host answers it wears how much was found. Pressing it keeps only its things.
 */
function BotFilter({
  bot,
  answer,
  count,
  picked,
  faded,
  onPick,
}: {
  bot: Bot
  answer: Answer
  count: number
  picked: boolean
  faded: boolean
  onPick: () => void
}) {
  const says =
    answer === "asking"
      ? "still looking"
      : answer === "away"
        ? `offline, ${count} found`
        : `${count} found`
  return (
    <button
      type="button"
      aria-pressed={picked}
      aria-label={`${bot.name}, ${says}`}
      onClick={onPick}
      style={hubStyle(bot.face.hue, answer === "away")}
      className={cn(
        HUB_CLASS,
        "relative inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-background transition-opacity focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        picked && "bg-(--hub-soft) ring-2 ring-(--hub) ring-inset",
        faded && "opacity-40",
      )}
    >
      <CoinFace
        coin={bot}
        size={38}
        state={answer === "asking" ? "busy" : answer === "away" ? "offline" : "idle"}
      />
      {count > 0 && (
        <span
          aria-hidden
          className="absolute right-0 bottom-0 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[11px] leading-none font-semibold text-background tabular-nums ring-2 ring-background"
        >
          {count}
        </span>
      )}
    </button>
  )
}

interface PickProps {
  found: Found
  value: Narrowing
  onChange: (next: Narrowing) => void
}

/** Who: every bot searched, or with many of them the ones with something to show or still looking. */
export function BotPicks({
  bots,
  answers,
  found,
  value,
  onChange,
}: PickProps & { bots: Bot[]; answers: Record<string, Answer> }) {
  const hits = hitsOf(found)
  // Each side counts what the other leaves. A face left with none can still be picked, and says so.
  const ofBot = (id: string) => narrowed(hits, { bot: id, kind: value.kind }).length
  const shown =
    bots.length > 6
      ? bots.filter((b) => b.id === value.bot || answers[b.id] === "asking" || ofBot(b.id) > 0)
      : bots
  return shown.map((b) => {
    const answer = answers[b.id] ?? "in"
    const count = ofBot(b.id)
    const empty = answer !== "asking" && hits.length > 0 && count === 0
    return (
      <BotFilter
        key={b.id}
        bot={b}
        answer={answer}
        count={count}
        picked={value.bot === b.id}
        faded={value.bot !== b.id && (Boolean(value.bot) || empty)}
        onPick={() => onChange({ ...value, bot: value.bot === b.id ? undefined : b.id })}
      />
    )
  })
}

/** The kinds that would leave something to show, and the one picked. */
const kindsIn = (found: Found, value: Narrowing) =>
  (Object.keys(SEARCH_KINDS) as SearchKind[]).filter(
    (k) => k === value.kind || narrowed(hitsOf(found), { bot: value.bot, kind: k }).length > 0,
  )

/** What: a chip for each kind that was found. */
export function KindPicks({ found, value, onChange }: PickProps) {
  return kindsIn(found, value).map((k) => {
    const { name, icon: Icon } = SEARCH_KINDS[k]
    const on = value.kind === k
    return (
      <button
        key={k}
        type="button"
        aria-pressed={on}
        onClick={() => onChange({ ...value, kind: on ? undefined : k })}
        className="group/kind inline-flex h-11 shrink-0 items-center focus-visible:outline-none"
      >
        <span
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap group-focus-visible/kind:ring-2 group-focus-visible/kind:ring-ring",
            on
              ? "bg-foreground text-background"
              : "bg-muted text-foreground/80 group-hover/kind:bg-accent",
          )}
        >
          <Icon aria-hidden className="size-4" />
          {name}
          <span className={cn("tabular-nums", on ? "opacity-70" : "text-muted-foreground")}>
            {narrowed(hitsOf(found), { bot: value.bot, kind: k }).length}
          </span>
        </span>
      </button>
    )
  })
}

/** A row of picks that scrolls sideways where it must. Pressing a pick again drops it. */
export function PickRow({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={cn(
        "flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto overscroll-x-contain",
        className,
      )}
    >
      {children}
    </div>
  )
}

export const PickDivider = () => <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-border" />

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

const ROW =
  "flex min-h-14 w-full items-center gap-3 rounded-[18px] px-2.5 py-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"

/** Whose it is and what it is: the bot's face with the kind on its corner, or the kind alone. */
export function ThingMark({
  thing,
  faces,
  size = 40,
}: {
  thing: Findable
  faces: boolean
  size?: number
}) {
  const Icon = SEARCH_KINDS[thing.kind].icon
  if (!faces)
    return (
      <span
        aria-hidden
        style={{ width: size, height: size }}
        className="inline-flex shrink-0 items-center justify-center rounded-[14px] bg-(--hub-soft) text-(--hub-fg)"
      >
        <Icon className="size-5" />
      </span>
    )
  return (
    <span aria-hidden className="relative inline-flex shrink-0">
      <CoinFace coin={thing.bot} size={size} cue={false} />
      <span className="absolute -right-1 -bottom-1 inline-flex size-5 items-center justify-center rounded-full bg-foreground text-background ring-2 ring-background">
        <Icon className="size-3" />
      </span>
    </span>
  )
}

export function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-background px-1.5 font-mono text-[11px] whitespace-nowrap text-muted-foreground ring-1 ring-border">
      {children}
    </kbd>
  )
}

/** One thing found. By name it is a title and its line; from inside, the words are the row. */
export function HitRow({
  hit,
  words,
  faces,
  active,
  onOpen,
  onOver,
}: {
  hit: Hit
  words: readonly string[]
  /** More than one bot is searched, so a row says whose it is. */
  faces: boolean
  active?: boolean
  onOpen: () => void
  onOver?: () => void
}) {
  const { thing, said, by } = hit
  const inside = by === "inside"
  const who = sayer(said)
  return (
    <button
      type="button"
      id={rowId(thing.id)}
      role="option"
      aria-selected={Boolean(active)}
      tabIndex={-1}
      onClick={onOpen}
      onPointerMove={onOver}
      style={hubStyle(thing.bot.face.hue)}
      className={cn(HUB_CLASS, ROW, inside && "items-start", active && "bg-accent")}
    >
      <span className={cn("inline-flex", inside && "pt-0.5")}>
        <ThingMark thing={thing} faces={faces} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              inside ? "text-[13px] text-muted-foreground" : "font-medium",
            )}
          >
            <Lit text={thing.title} words={inside ? [] : words} />
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">{thing.when}</span>
        </span>
        <span
          className={cn(
            inside
              ? "line-clamp-2 text-[15px] leading-[21px]"
              : "block truncate text-sm text-muted-foreground",
          )}
        >
          {who && <span className="font-medium text-muted-foreground">{who} </span>}
          <Lit text={lineOf(hit)} words={inside ? words : []} />
        </span>
      </span>
      {hit.count > 1 && (
        <span
          aria-label={`${hit.count} places`}
          className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center self-center rounded-full bg-(--hub-soft) px-1.5 text-xs font-semibold text-(--hub-fg) tabular-nums"
        >
          {hit.count}
        </span>
      )}
    </button>
  )
}

/** Somewhere to go: a place, a bot, a setting. */
export function GoRow({
  to,
  words,
  active,
  onOpen,
  onOver,
}: {
  to: Destination
  words: readonly string[]
  active?: boolean
  onOpen: () => void
  onOver?: () => void
}) {
  const Icon = DESTINATION_ICONS[to.id] ?? Settings2Icon
  return (
    <button
      type="button"
      id={rowId(to.id)}
      role="option"
      aria-selected={Boolean(active)}
      tabIndex={-1}
      onClick={onOpen}
      onPointerMove={onOver}
      style={to.bot && hubStyle(to.bot.face.hue)}
      className={cn(to.bot && HUB_CLASS, ROW, active && "bg-accent")}
    >
      {to.bot ? (
        <CoinFace coin={to.bot} size={40} cue={false} />
      ) : (
        <span
          aria-hidden
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background"
        >
          <Icon className="size-5" />
        </span>
      )}
      <span className="min-w-0 flex-1 truncate font-medium">
        <Lit text={to.name} words={words} />
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{to.what}</span>
      <ArrowRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

export function GroupHead({ children }: { children: ReactNode }) {
  return (
    <p className="px-2.5 pt-3 pb-1 text-[13px] font-semibold text-muted-foreground">{children}</p>
  )
}

// ---------------------------------------------------------------------------------------------
// Before typing, nothing found, and what couldn't be looked through
// ---------------------------------------------------------------------------------------------

/** Before typing: what was open last, and what was asked before. */
export function Before({
  faces,
  last,
  asked,
  onOpen,
  onWords,
}: {
  faces: boolean
  last: Findable[]
  asked: readonly string[]
  onOpen: (thing: Findable) => void
  onWords: (words: string) => void
}) {
  return (
    <div className="flex flex-col">
      {last.length > 0 && <GroupHead>Last open</GroupHead>}
      {last.map((thing) => (
        <button
          key={thing.id}
          type="button"
          onClick={() => onOpen(thing)}
          style={hubStyle(thing.bot.face.hue)}
          className={cn(HUB_CLASS, ROW)}
        >
          <ThingMark thing={thing} faces={faces} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{thing.title}</span>
            <span className="block truncate text-sm text-muted-foreground">{thing.line}</span>
          </span>
          <span className="shrink-0 self-start pt-1 text-xs text-muted-foreground">
            {thing.when}
          </span>
        </button>
      ))}
      {asked.length > 0 && <GroupHead>Searched before</GroupHead>}
      <div className="flex flex-wrap gap-x-2 px-2.5 pb-1">
        {asked.map((words) => (
          <button
            key={words}
            type="button"
            onClick={() => onWords(words)}
            className="group/words inline-flex h-11 max-w-full items-center focus-visible:outline-none"
          >
            <span className="inline-flex h-9 min-w-0 items-center gap-1.5 rounded-full bg-muted px-3 text-sm font-medium whitespace-nowrap group-hover/words:bg-accent group-focus-visible/words:ring-2 group-focus-visible/words:ring-ring">
              <HistoryIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{words}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

const names = (bots: Bot[]) =>
  bots.length < 3
    ? bots.map((b) => b.name).join(" and ")
    : `${bots
        .slice(0, -1)
        .map((b) => b.name)
        .join(", ")} and ${bots[bots.length - 1].name}`

const WHY: Record<Why, (host: string, bots: string) => string> = {
  away: (host, bots) => `${host} is offline. Only what this device kept from ${bots}.`,
  old: (host, bots) => `${host} needs a newer Gots plugin. Only names from ${bots}.`,
  failed: (host, bots) => `${host} couldn’t look through everything of ${bots}.`,
}

/** What the results leave out, one line a host, so a missing thing is never read as not there. */
export function Unheard({
  bots,
  answers,
  offline,
}: {
  bots: Bot[]
  answers: Record<string, Answer>
  offline?: boolean
}) {
  const hosts = unheard(bots, answers)
  if (!hosts.length) return null
  return (
    <div role="status" className="flex flex-col gap-2 px-2.5 pt-4 pb-2 text-sm">
      {offline ? (
        <p className="text-muted-foreground">
          You’re offline. Only names and what this device kept.
        </p>
      ) : (
        hosts.map((h) => (
          <p key={`${h.host} ${h.why}`} className="flex items-center gap-2.5 text-muted-foreground">
            <span aria-hidden className="flex shrink-0 -space-x-2">
              {h.bots.map((b) => (
                <CoinFace
                  key={b.id}
                  coin={b}
                  size={24}
                  cue={false}
                  state={h.why === "away" ? "offline" : "idle"}
                />
              ))}
            </span>
            <span className="min-w-0 flex-1">{WHY[h.why](h.host, names(h.bots))}</span>
          </p>
        ))
      )}
    </div>
  )
}

/** Nothing found: say so, drop the narrowing if there is one, or have a bot look its own way. */
export function Nothing({
  query,
  narrowing,
  asks,
  onWiden,
  onAsk,
}: {
  query: string
  narrowing: Narrowing
  /** The bot picked, or the one that is asked. */
  asks: Bot
  onWiden: () => void
  onAsk: () => void
}) {
  const where = [
    narrowing.kind && SEARCH_KINDS[narrowing.kind].name,
    narrowing.bot && asks.name,
  ].filter(Boolean)
  return (
    <EmptyState
      icon={<SearchXIcon aria-hidden />}
      action={
        <div className="flex flex-col items-center gap-2">
          {where.length > 0 && (
            <Button variant="secondary" className="h-11 px-5 whitespace-nowrap" onClick={onWiden}>
              Search everything
            </Button>
          )}
          <Button
            className={cn(HUB_CLASS, "h-11 bg-(--hub) px-5 whitespace-nowrap hover:bg-(--hub)/85")}
            style={hubStyle(asks.face.hue)}
            onClick={onAsk}
          >
            Ask {asks.name} to look
          </Button>
        </div>
      }
    >
      Nothing for “{query}”{where.length > 0 && ` in ${where.join(" with ")}`}
    </EmptyState>
  )
}

// ---------------------------------------------------------------------------------------------
// A look before opening, and stepping through what was found once it is open
// ---------------------------------------------------------------------------------------------

/** The hit the arrow keys stand on, with what was said round it: a desktop's right half. */
export function Peek({
  hit,
  words,
  onOpen,
}: {
  hit: Hit
  words: readonly string[]
  onOpen: () => void
}) {
  const { thing, round } = hit
  const bot = thing.bot
  const kind = SEARCH_KINDS[thing.kind]
  return (
    <aside
      aria-label={`A look at ${thing.title}`}
      style={hubStyle(bot.face.hue)}
      className={cn(
        HUB_CLASS,
        "flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-5",
      )}
    >
      <header className="flex flex-col gap-3">
        <span className="inline-flex">
          <ThingMark thing={thing} faces size={52} />
        </span>
        <div>
          <h2 className="text-[19px] leading-snug font-semibold tracking-tight text-balance">
            {thing.title}
          </h2>
          <p className="text-[13px] text-muted-foreground">
            {[kind.one, bot.name, thing.when].join(" · ")}
          </p>
        </div>
      </header>
      {thing.bars && <Bars bars={thing.bars} />}
      <div className="flex flex-1 flex-col gap-2.5">
        {round.length ? (
          round.map((line, i) => {
            const { mine } = line
            const hot = litRanges(line.text, words).length > 0
            return (
              <p
                key={i}
                className={cn(
                  "max-w-[92%] text-[15px] leading-[22px]",
                  mine && "self-end rounded-[18px] bg-(--hub-soft) px-3.5 py-2",
                  !hot && "opacity-60",
                )}
              >
                {!mine && sayer(line) && (
                  <span className="block text-xs font-semibold text-(--hub-fg)">{sayer(line)}</span>
                )}
                <Lit text={line.text} words={words} />
              </p>
            )
          })
        ) : (
          <p className="text-[15px] text-muted-foreground">{thing.line}</p>
        )}
      </div>
      <Button
        className="h-11 w-full gap-2 bg-(--hub) whitespace-nowrap hover:bg-(--hub)/85"
        onClick={onOpen}
      >
        Open
        <CornerDownLeftIcon aria-hidden className="size-4" />
      </Button>
    </aside>
  )
}

/** A canvas as its own bars, in its bot's colour. */
function Bars({ bars, className }: { bars: number[]; className?: string }) {
  const most = Math.max(...bars)
  return (
    <span
      aria-hidden
      className={cn("flex h-24 items-end gap-1.5 rounded-2xl bg-(--hub-soft) px-4 pt-4", className)}
    >
      {bars.map((v, i) => (
        <span
          key={i}
          className="flex-1 rounded-t-md bg-(--hub)"
          style={{ height: `${(v / most) * 100}%` }}
        />
      ))}
    </span>
  )
}

/** Lights words in the page inside, and stands on the ones in its child `at`. */
export function LitPage({
  words,
  at,
  children,
}: {
  words: readonly string[]
  at?: number
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const typed = words.join(" ")
  useEffect(() => {
    const page = box.current?.firstElementChild
    const now = at === undefined ? undefined : page?.children[at]
    now?.scrollIntoView?.({ block: "center" })
    return page ? lightWords(page, typed.split(" ").filter(Boolean), now) : undefined
  }, [typed, at])
  return <div ref={box}>{children}</div>
}
