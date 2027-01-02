/**
 * Shelf's pieces, drawn the same by the board and the real place: a kind's chip, a card in the list,
 * the pick for the time you have, what was just saved, an item's page
 * (its summary, points and parts, or the steps while it reads, or the fixes when it couldn't) and an
 * answer's page with its sources. Each takes what it shows and what a tap does, and keeps no data.
 */
import {
  ArrowRightIcon,
  CheckIcon,
  ClipboardIcon,
  GlobeIcon,
  LibraryBigIcon,
  LinkIcon,
  MessageCircleIcon,
  PencilIcon,
  RepeatIcon,
  Share2Icon,
  TelescopeIcon,
  TriangleAlertIcon,
} from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { BackButton, INPUT, PageTopBar, PageTitle, PhoneTop, PillButton } from "./page-frame"
import { useDevice } from "./responsive"
import { HeadCoin } from "./thread-bar"
import {
  KINDS,
  READ_STEPS,
  TIMES,
  openWord,
  savedLine,
  stepAt,
  saversOf,
  timeOf,
  type ShelfAnswer,
  type ShelfFilter,
  type ShelfItem,
  type ShelfKind,
} from "./shelf-data"
import { EmptyState, FilterChips, LeadParts, StageList, WorkSpinner, type Tone } from "./work-marks"

/** A kind's chip: its icon and name, in its own colour. */
export function KindChip({ kind, className }: { kind: ShelfKind; className?: string }) {
  const k = KINDS[kind]
  const Icon = k.icon
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold whitespace-nowrap",
        k.tint,
        k.ink,
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {k.name}
    </span>
  )
}

/** One card in the list: what it is, its take, how long it takes, who saved it and when. */
export function ShelfCard({
  item,
  saver,
  coin,
  onOpen,
}: {
  item: ShelfItem
  /** The saving bot's name. */
  saver: string
  /** The saving bot's face, where more than one bot saves here. */
  coin?: Bot
  onOpen: () => void
}) {
  const time = timeOf(item)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-w-0 flex-col gap-2 rounded-[22px] bg-muted/50 p-4 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="flex items-center gap-2">
        <KindChip kind={item.kind} />
        {item.state === "link" ? (
          <span className="text-xs text-muted-foreground">Link only</span>
        ) : (
          time && <span className="text-xs whitespace-nowrap text-muted-foreground">{time}</span>
        )}
        {item.unread && !item.done && (
          <span aria-label="Unread" className="ml-auto size-2 shrink-0 rounded-full bg-info" />
        )}
        {item.done && <CheckIcon aria-label="Done" className="ml-auto size-4 text-success-ink" />}
      </span>
      <span className="line-clamp-2 text-[17px] leading-snug font-semibold">{item.title}</span>
      {item.take && <span className="line-clamp-2 text-sm text-muted-foreground">{item.take}</span>}
      <span className="mt-auto flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
        {item.who === "bot" && coin && <CoinFace coin={coin} size={20} label={saver} />}
        <span className="truncate">
          {item.who === "you" ? "You" : saver} · {item.source} · {item.when}
        </span>
      </span>
    </button>
  )
}

export function ShelfSkeleton({ label }: { label: string }) {
  const device = useDevice()
  return (
    <div role="status" data-skeleton="shelf" className="m-skeleton flex flex-col gap-6">
      <span className="sr-only">{label}</span>
      <div
        aria-hidden
        className={cn(
          "grid items-start gap-3",
          device === "desktop" ? "grid-cols-3" : device === "tablet" && "grid-cols-2",
        )}
      >
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex min-w-0 flex-col gap-2 rounded-[22px] bg-muted/50 p-4">
            <span className="flex items-center gap-2">
              <span className="m-skeleton-block h-6 w-16 rounded-full" />
              <span className="m-skeleton-block h-3 w-10 rounded-full" />
            </span>
            <span className="m-skeleton-block h-4 w-4/5 rounded-full" />
            <span className="m-skeleton-block h-4 w-2/3 rounded-full" />
            <span className="m-skeleton-block h-3 w-3/4 rounded-full" />
            <span className="m-skeleton-block h-3 w-1/2 rounded-full" />
            <span className="mt-1 flex items-center gap-1.5 pt-1">
              <span className="m-skeleton-block size-5 rounded-full" />
              <span className="m-skeleton-block h-3 w-1/2 rounded-full" />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** The fixed part of Shelf while its cards load: real disabled filters, skeleton content. */
export function ShelfLoading({ label }: { label: string }) {
  const phone = useDevice() === "phone"
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div aria-hidden className="flex min-h-44 flex-col gap-4 rounded-3xl bg-muted/35 p-5">
          <span className="m-skeleton-block h-5 w-32 rounded-full" />
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="m-skeleton-block h-11 w-20 rounded-full" />
            ))}
          </div>
          <span className="m-skeleton-block h-3 w-3/5 rounded-full" />
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-[15px] font-semibold">Just saved</h2>
          <div aria-hidden className="flex min-h-12 items-center gap-3 rounded-2xl bg-card p-3">
            <span className="m-skeleton-block size-9 rounded-xl" />
            <span className="flex flex-1 flex-col gap-1.5">
              <span className="m-skeleton-block h-4 w-40 rounded-full" />
              <span className="m-skeleton-block h-3 w-28 rounded-full" />
            </span>
          </div>
        </div>
      </div>
      <section aria-label="Everything saved" className="flex flex-col gap-3">
        <ShelfFilters
          items={[]}
          phone={phone}
          filter="all"
          onFilter={() => undefined}
          who="all"
          onWho={() => undefined}
          nameOf={() => ""}
          disabled
        />
        <ShelfSkeleton label={label} />
      </section>
    </div>
  )
}

/** A chip on the dark pick card: the time chosen in light, the rest faint. */
function DarkChip({
  on,
  children,
  onClick,
}: {
  on?: boolean
  children: ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      data-sound="select"
      onClick={onClick}
      className={cn(
        "inline-flex h-11 shrink-0 items-center rounded-full px-3.5 text-sm font-medium whitespace-nowrap",
        on
          ? "bg-background text-foreground"
          : "bg-background/12 text-background hover:bg-background/20",
      )}
    >
      {children}
    </button>
  )
}

/**
 * One thing for the time you have: pick a time, and the longest unread item that fits comes up, with
 * a way to start it, another that fits, or put it off for a week.
 */
export function PickCard({
  time,
  onTime,
  item,
  onStart,
  onAnother,
  onNotNow,
}: {
  time: number | null
  onTime: (t: number) => void
  /** The item that fits, or none. */
  item?: ShelfItem
  onStart: () => void
  onAnother?: () => void
  onNotNow: () => void
}) {
  return (
    <section
      aria-label="Got some time?"
      className="ink-card flex flex-col gap-4 rounded-[26px] bg-foreground p-5 text-background"
    >
      <h2 className="text-lg font-semibold">Got some time?</h2>
      <div className="flex gap-2 overflow-x-auto">
        {TIMES.map((t) => (
          <DarkChip key={t.key} on={time === t.key} onClick={() => onTime(t.key)}>
            {t.name}
          </DarkChip>
        ))}
      </div>
      {time === null && (
        <p className="text-sm text-background/70">One unread thing that fits, the longest first.</p>
      )}
      {time !== null &&
        (item ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-background/70">
                {timeOf(item)} · {item.source}
              </span>
              <span className="text-[19px] leading-snug font-semibold">{item.title}</span>
              {item.why && <span className="text-sm text-background/70">{item.why}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onStart}
                className="inline-flex h-11 items-center gap-1.5 rounded-full bg-background px-4 text-sm font-semibold whitespace-nowrap text-foreground"
              >
                {item.kind === "watch"
                  ? "Watch now"
                  : item.kind === "listen"
                    ? "Listen now"
                    : "Start reading"}
                <ArrowRightIcon aria-hidden className="size-4" />
              </button>
              {onAnother && <DarkChip onClick={onAnother}>Another</DarkChip>}
              <DarkChip onClick={onNotNow}>Not now</DarkChip>
            </div>
          </div>
        ) : (
          <p className="text-sm text-background/70">Nothing unread fits. Try a longer time.</p>
        ))}
    </section>
  )
}

/** The last few saved: each one reading, failed, or ready with its time. */
export function JustSaved({ items, onOpen }: { items: ShelfItem[]; onOpen: (id: string) => void }) {
  if (!items.length) return null
  return (
    <section aria-label="Just saved" className="flex flex-col gap-2">
      <h2 className="text-[15px] font-semibold">Just saved</h2>
      <ul className="flex flex-col">
        {items.map((x) => (
          <li key={x.id}>
            <button
              type="button"
              onClick={() => onOpen(x.id)}
              className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left hover:bg-muted"
            >
              <KindChip kind={x.kind} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{x.title}</span>
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-sm",
                    x.state === "failed" ? "text-destructive-ink" : "text-muted-foreground",
                  )}
                >
                  {x.state === "reading" && <WorkSpinner className="size-3.5" />}
                  {x.state === "reading"
                    ? x.step === "summarising"
                      ? "Summarising…"
                      : "Reading…"
                    : x.state === "failed"
                      ? "Couldn’t read it · open to fix"
                      : `Ready${timeOf(x) ? ` · ${timeOf(x)}` : ""}`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Nothing saved yet: the three ways things get here. */
export function EmptyWays({ botName }: { botName: string }) {
  const ways: [ReactNode, string, string][] = [
    [<Share2Icon key="s" />, "From any app", "Share, then Save to Shelf"],
    [<MessageCircleIcon key="c" />, "In a chat", `Tell ${botName} “save this”`],
    [<RepeatIcon key="r" />, "A routine", "Saves new posts from a feed"],
  ]
  return (
    <EmptyState
      icon={<LibraryBigIcon />}
      className="pt-10"
      action={
        <ul className="flex w-full max-w-sm flex-col gap-2 text-left">
          {ways.map(([icon, title, sub]) => (
            <li key={title} className="flex items-center gap-3 rounded-2xl bg-muted/50 p-3">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-background [&_svg]:size-5">
                {icon}
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{title}</span>
                <span className="block text-sm text-muted-foreground">{sub}</span>
              </span>
            </li>
          ))}
        </ul>
      }
    >
      <span className="block text-lg font-semibold text-foreground">Nothing saved yet</span>
      Save it once. Your bots read it and can answer from it.
    </EmptyState>
  )
}

/** A page's head: back to the shelf, and anything the page adds on the right. */
export function ShelfPageHead({
  onBack,
  backTo,
  coin,
  onProfile,
  children,
}: {
  onBack: () => void
  backTo?: string
  coin?: Bot
  onProfile?: () => void
  children?: ReactNode
}) {
  const phone = useDevice() === "phone"
  return (
    <header className={cn("flex items-center gap-2", phone ? "px-3 py-2" : "px-7 pt-5 pb-2")}>
      <BackButton to={backTo ?? "Shelf"} onClick={onBack} />
      <span className="flex-1" />
      {phone && coin && (
        // Where a start page's coin lands as what it saved or asked opens.
        <HeadCoin bot={coin} size={32} onProfile={onProfile} />
      )}
      <span className="flex-1" />
      {children}
    </header>
  )
}

/** A section of an item's page: its name, a move beside it, then what it holds. */
function Part({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold">
        <span className="flex-1">{title}</span>
        {action}
      </h2>
      {children}
    </section>
  )
}

/** One way to fix an item the host couldn't read. */
function Fix({
  icon,
  title,
  sub,
  onClick,
}: {
  icon: ReactNode
  title: string
  sub: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-3 rounded-2xl bg-background p-3 text-left ring-1 ring-border hover:bg-muted"
    >
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-muted [&_svg]:size-5">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-muted-foreground">{sub}</span>
      </span>
    </button>
  )
}

/**
 * An item's page. While the host reads it: the steps. When it couldn't: why, and the three fixes.
 * When it's ready: why you saved it, the take, the summary, key points, parts and where it was used.
 */
export function ItemPage({
  item,
  saver,
  coin,
  why,
  onWhy,
  onUse,
  onEditSummary,
  onPaste,
  onChrome,
  onKeepLink,
  onRetry,
}: {
  item: ShelfItem
  /** The bot that saved or reads it. */
  saver: string
  /** The saving bot's face, where more than one bot saves here. */
  coin?: Bot
  /** The why being written, or null while it shows. */
  why: string | null
  onWhy: (v: string | null, save?: boolean) => void
  onUse: (i: number) => void
  onEditSummary: () => void
  onPaste: () => void
  onChrome: () => void
  onKeepLink: () => void
  onRetry: () => void
}) {
  const phone = useDevice() === "phone"
  return (
    <article
      className={cn(
        "mx-auto flex w-full max-w-[720px] flex-col gap-6",
        phone ? "px-4 pb-10" : "px-7 pt-2 pb-10",
      )}
    >
      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          {item.who === "bot" && coin && <CoinFace coin={coin} size={20} label={saver} />}
          <KindChip kind={item.kind} />
          <span className="truncate">{item.source}</span>
        </span>
        <h1 className="text-[26px] leading-tight font-semibold tracking-tight">{item.title}</h1>
        <p className="text-sm text-muted-foreground">
          {savedLine(item, saver)}
          {timeOf(item) && ` · ${timeOf(item)}`}
        </p>
      </div>
      {why === null ? (
        <button
          type="button"
          onClick={() => onWhy(item.why)}
          className="flex items-start gap-2 rounded-2xl bg-warning/12 px-4 py-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-warning-ink">Why you saved it</span>
            <span className={cn("block", !item.why && "text-muted-foreground")}>
              {item.why || "Add a line on why…"}
            </span>
          </span>
          <PencilIcon aria-label="Change why" className="mt-1 size-4 text-muted-foreground" />
        </button>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            onWhy(why, true)
          }}
        >
          <input
            aria-label="Why you saved it"
            className={INPUT}
            value={why}
            placeholder="For…"
            onChange={(e) => onWhy(e.target.value)}
          />
          <button
            type="submit"
            data-sound="success"
            className="inline-flex h-12 shrink-0 items-center rounded-full bg-foreground px-4 text-sm font-semibold whitespace-nowrap text-background"
          >
            Save
          </button>
        </form>
      )}
      {item.state === "reading" && (
        <Part title={`${saver} is reading it`}>
          <StageList
            steps={READ_STEPS.map((t, i) => ({
              t,
              done: i < stepAt(item.step),
              now: i === stepAt(item.step),
            }))}
          />
          <p className="text-sm text-muted-foreground">
            It shows up on your shelf when it’s ready.
          </p>
        </Part>
      )}
      {item.state === "failed" && (
        <Part title="Couldn’t read it">
          <p className="flex gap-2 rounded-2xl bg-destructive/10 p-4 text-destructive-ink">
            <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{item.error}</span>
          </p>
          <div className="flex flex-col gap-2">
            <Fix
              icon={<ClipboardIcon />}
              title="Paste the text"
              sub="From your clipboard"
              onClick={onPaste}
            />
            <Fix
              icon={<GlobeIcon />}
              title="Use your Chrome"
              sub={`If Chrome is on for ${saver}`}
              onClick={onChrome}
            />
            <Fix
              icon={<LinkIcon />}
              title="Keep the link"
              sub="Found by its title, no answers"
              onClick={onKeepLink}
            />
          </div>
          <PillButton size={44} onClick={onRetry} className="self-start">
            Try again
          </PillButton>
        </Part>
      )}
      {item.state === "link" && (
        <p className="rounded-2xl bg-muted/60 p-4 text-muted-foreground">
          Only the link is kept. Search finds it by its title, but your bots can’t answer from it.
        </p>
      )}
      {item.state === "ready" && (
        <>
          {item.take && <p className="text-lg text-pretty">{item.take}</p>}
          {item.note && (
            <p className="rounded-2xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
              {item.note}
            </p>
          )}
          {item.summary && (
            <Part
              title="Summary"
              action={
                <PillButton size={44} onClick={onEditSummary}>
                  Edit
                </PillButton>
              }
            >
              <p className="text-pretty text-foreground/90">{item.summary}</p>
            </Part>
          )}
          {item.points.length > 0 && (
            <Part title="Key points">
              <ul className="flex list-disc flex-col gap-1.5 pl-5 text-foreground/90">
                {item.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Part>
          )}
          {item.parts.length > 1 && (
            <Part title="Parts">
              <ol className="flex flex-col rounded-[22px] bg-muted/50 p-2">
                {item.parts.map((p) => (
                  <li key={p.n} className="flex items-center gap-3 px-2 py-2">
                    <span className="w-5 text-right text-sm text-muted-foreground tabular-nums">
                      {p.n + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    <span className="text-sm whitespace-nowrap text-muted-foreground">
                      {p.minutes} min
                    </span>
                  </li>
                ))}
              </ol>
            </Part>
          )}
          {item.tags.length > 0 && (
            <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
              {item.tags.map((t) => (
                <li key={t} className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                  {t}
                </li>
              ))}
            </ul>
          )}
          {item.used.length > 0 && (
            <Part title="Used in">
              <ul className="flex flex-col">
                {item.used.map((u, i) => (
                  <li key={`${u.kind}-${u.title}`}>
                    <button
                      type="button"
                      onClick={() => onUse(i)}
                      className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-muted"
                    >
                      {u.kind === "research" ? (
                        <TelescopeIcon aria-hidden className="size-4 text-muted-foreground" />
                      ) : (
                        <MessageCircleIcon aria-hidden className="size-4 text-muted-foreground" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{u.title}</span>
                      <span className="text-sm text-muted-foreground">{u.when}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Part>
          )}
        </>
      )}
    </article>
  )
}

/**
 * An item page's moves, at its foot: open the original, ask about it, done. Saved words have no
 * original, so they come without Open.
 */
export function ItemActs({
  item,
  onOpen,
  onAsk,
  onDone,
}: {
  item: ShelfItem
  onOpen?: () => void
  onAsk: () => void
  onDone: () => void
}) {
  const ready = item.state === "ready"
  return (
    <div className="flex gap-2">
      {onOpen && (
        <PillButton size={48} dark onClick={onOpen} className="flex-1">
          {openWord(item)}
        </PillButton>
      )}
      {ready && (
        <PillButton size={48} onClick={onAsk}>
          Ask
        </PillButton>
      )}
      {(ready || item.state === "link") && (
        <PillButton size={48} onClick={onDone}>
          {item.done ? "Not done" : "Done"}
        </PillButton>
      )}
    </div>
  )
}

/** The answer to a question asked of the shelf: the words, then each item it used. */
export function AnswerPage({
  answer,
  waiting,
  onSource,
}: {
  answer: ShelfAnswer
  waiting: boolean
  onSource: (id: string) => void
}) {
  const phone = useDevice() === "phone"
  return (
    <article
      className={cn(
        "mx-auto flex w-full max-w-[720px] flex-col gap-5",
        phone ? "px-4 pb-10" : "px-7 pt-2 pb-10",
      )}
    >
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[26px] leading-tight font-semibold tracking-tight">
          {answer.question}
        </h1>
        {waiting ? (
          <span
            aria-hidden
            className="m-skeleton-block h-4 w-40 rounded-full"
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Searched {answer.searched} · used {answer.used.length}
          </p>
        )}
      </div>
      {waiting ? (
        <div role="status" data-skeleton="shelf-answer" className="m-skeleton flex flex-col gap-5">
          <span className="sr-only">Searching your shelf…</span>
          <div aria-hidden className="flex flex-col gap-1">
            <span className="m-skeleton-block h-5 w-full rounded-full" />
            <span className="m-skeleton-block h-5 w-3/4 rounded-full" />
          </div>
          <div className="flex flex-col gap-2">
            <h2 aria-hidden className="text-[15px] font-semibold">
              Sources
            </h2>
            {[0, 1].map((source) => (
              <div
                key={source}
                aria-hidden
                className="flex items-start gap-3 rounded-2xl bg-muted/50 p-3"
              >
                <span className="m-skeleton-block size-6 shrink-0 rounded-full" />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="m-skeleton-block h-4 w-1/2 rounded-full" />
                  <span className="m-skeleton-block h-3 w-1/3 rounded-full" />
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="m-loaded flex flex-col gap-5">
          <p className="text-lg text-pretty">{answer.text}</p>
          {answer.used.length > 0 && (
            <section aria-label="Sources" className="flex flex-col gap-2">
              <h2 className="text-[15px] font-semibold">Sources</h2>
              <ol className="flex flex-col gap-2">
                {answer.used.map((u, i) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      onClick={() => onSource(u.id)}
                      className="flex w-full items-start gap-3 rounded-2xl bg-muted/50 p-3 text-left hover:bg-muted"
                    >
                      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{u.title}</span>
                        <span className="block truncate text-sm text-muted-foreground">
                          {u.source}
                          {u.part && ` · Part: ${u.part}`}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
    </article>
  )
}

/** An answer page's moves: carry it into a chat, or start research from it. */
export function AnswerActs({ onChat, onResearch }: { onChat: () => void; onResearch: () => void }) {
  return (
    <div className="flex gap-2">
      <PillButton size={48} dark onClick={onChat} className="flex-1">
        Continue in chat
      </PillButton>
      <PillButton size={48} onClick={onResearch}>
        Research more
      </PillButton>
    </div>
  )
}

/**
 * Shelf's home: its title and counts, then the pick and the ask (side by side on a wide screen),
 * what was just saved, and everything by kind. Nothing saved draws the three ways to save instead.
 */
export function ShelfHome({
  title,
  lead,
  note,
  pick,
  just,
  filters,
  cards,
  empty,
  botName,
  inHub,
  loading,
  homeRow,
  onBack,
  backTo,
  onSearch,
  top,
}: {
  title: string
  /** Puts the title in a bar of the page's own, as Lineup does. */
  top?: (title: ReactNode) => ReactNode
  lead: { t: string; tone?: Tone }[]
  /** A line the host's answer adds under the title, such as why it can't read new items. */
  note?: string
  pick: ReactNode
  just: ReactNode
  filters: ReactNode
  cards: ReactNode[]
  empty: boolean
  botName: string
  /** Drawn in the app's hub, which brings its own phone header and gutters. */
  inHub?: boolean
  /** The list is still on its way: draw the title and skeleton cards in the home's shape. */
  loading?: boolean
  /** The home sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
  onBack?: () => void
  backTo?: string
  onSearch?: () => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const bar = phone && inHub && !homeRow
  const heading = (
    <PageTitle
      title={title}
      sub={loading || !empty ? <LeadParts parts={lead} /> : undefined}
    />
  )
  return (
    <div
      className={cn(
        "m-loaded mx-auto flex w-full max-w-[1120px] flex-col gap-6",
        phone ? (inHub ? "pb-10" : "px-4 pb-10") : "px-7 pt-7 pb-10",
      )}
    >
      {phone && !inHub && <PhoneTop search="Search your shelf" />}
      {top ? (
        top(heading)
      ) : bar ? (
        <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch}>
          {heading}
        </PageTopBar>
      ) : (
        heading
      )}
      {note && <p className="text-sm text-warning-ink">{note}</p>}
      {loading ? (
        <ShelfLoading label="Reading your shelf…" />
      ) : empty ? (
        <EmptyWays botName={botName} />
      ) : (
        <>
          <div className={cn("grid items-start gap-4", !phone && "grid-cols-2")}>{pick}</div>
          {just}
          <section aria-label="Everything saved" className="flex flex-col gap-3">
            {filters}
            {cards.length ? (
              <div
                className={cn(
                  "grid gap-3",
                  device === "desktop" ? "grid-cols-3" : device === "tablet" && "grid-cols-2",
                )}
              >
                {cards}
              </div>
            ) : (
              <p className="py-6 text-center text-muted-foreground">Nothing here yet.</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}

/** The kind chips and, beside a wide screen, who saved it. */
export function ShelfFilters({
  items,
  filter,
  onFilter,
  who,
  onWho,
  nameOf,
  phone,
  disabled,
}: {
  items: ShelfItem[]
  filter: ShelfFilter
  onFilter: (f: ShelfFilter) => void
  who: string
  onWho: (w: string) => void
  /** A saving bot's name, by its id. */
  nameOf: (bot: string) => string
  phone: boolean
  /** Shown but not yet usable while the cards load. */
  disabled?: boolean
}) {
  const savers = saversOf(items)
  return (
    <div className="flex flex-col gap-2">
      <FilterChips
        label="Which kind"
        value={filter}
        onChange={onFilter}
        disabled={disabled}
        items={[
          { key: "all", name: "All" },
          { key: "read", name: "Read" },
          { key: "watch", name: "Watch" },
          { key: "listen", name: "Listen" },
          { key: "notes", name: "Notes" },
          { key: "done", name: "Done", count: items.filter((x) => x.done).length || undefined },
        ]}
      />
      {!phone && savers.length > 0 && (
        <FilterChips
          label="Who saved it"
          value={who}
          onChange={onWho}
          disabled={disabled}
          items={[
            { key: "all", name: "Everyone" },
            { key: "you", name: "You" },
            ...savers.map((id) => ({ key: id, name: nameOf(id) })),
          ]}
        />
      )}
    </div>
  )
}
