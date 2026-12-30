/**
 * The pieces of the Routines board: the card for a routine that keeps failing, the hero for what runs
 * next, a row in one of the home's lists, and a fact about one routine. A failing card is red at the
 * edge and quotes the server's own error; the hero leads with the time it runs.
 */
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"
import { botById, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { Acts, type Act } from "./page-frame"
import { useDevice } from "./responsive"
import { PICKED, usePick } from "./selection"
import { GREEN_TEXT, RunHistory, RunStrip, WorkSpinner, type Run } from "./work-marks"

/** A routine that keeps failing: why, the server's own words, its last runs, and the ways out. */
export function FailCard({
  name,
  sched,
  why,
  error,
  strip,
  stripLabel,
  acts,
  onOpen,
}: {
  name: string
  sched: string
  why: string
  error?: string
  strip: Run[]
  stripLabel: string
  acts: Act[]
  onOpen?: () => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-3xl bg-card p-4 ring-[1.5px] ring-destructive/40">
      <button
        type="button"
        onClick={onOpen}
        className="-m-2 flex flex-col gap-0.5 rounded-2xl p-2 text-left"
      >
        <span className="text-[13px] font-semibold text-destructive-ink">{why}</span>
        <span className="font-semibold">{name}</span>
        <span className="text-sm text-muted-foreground">{sched}</span>
      </button>
      {error && (
        <p className="rounded-2xl bg-destructive/8 px-3 py-2.5 font-mono text-[13px] text-destructive-ink">
          {error}
        </p>
      )}
      <RunStrip runs={strip} label={stripLabel} height={18} />
      <Acts acts={acts} size={38} />
    </div>
  )
}

/** What runs next: the day and time large, how soon, what it said last time and its last runs. */
export function NextHero({
  name,
  day,
  clock,
  soon,
  sched,
  saidWhen,
  said,
  runs,
  onPick,
  acts,
  onOpen,
}: {
  name: string
  day: string
  clock: string
  soon: string
  sched: string
  saidWhen: string
  said: string
  /** Its finished runs oldest first, as bars that fill the strip's width. */
  runs: Run[]
  onPick?: (i: number) => void
  acts: Act[]
  onOpen?: () => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  return (
    <section
      aria-label={`Next up: ${name}`}
      className={cn(
        "flex gap-5 rounded-3xl bg-primary/6 p-5 ring-1 ring-primary/20 dark:bg-success/8 dark:ring-success/25",
        phone ? "flex-col" : "flex-row",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="-m-2 flex shrink-0 flex-col items-start gap-1 rounded-2xl p-2 text-left"
        style={{ minWidth: phone ? undefined : device === "tablet" ? 246 : 276 }}
      >
        <span className={cn("text-sm font-semibold", GREEN_TEXT)}>Next up · {day}</span>
        <span
          className="leading-none font-semibold tracking-tight whitespace-nowrap tabular-nums"
          style={{ fontSize: phone ? 56 : 64 }}
        >
          {clock}
        </span>
        <span className="text-sm text-muted-foreground">{soon}</span>
        <span className="mt-2 text-lg font-semibold">{name}</span>
        <span className="text-sm text-muted-foreground">{sched}</span>
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <figure className="flex flex-col gap-1 rounded-2xl bg-background/70 px-3.5 py-3 dark:bg-background/40">
          <figcaption className="text-xs font-medium text-muted-foreground">{saidWhen}</figcaption>
          <blockquote
            className={cn("text-[15px] leading-snug", phone ? "line-clamp-2" : "line-clamp-3")}
          >
            {said}
          </blockquote>
        </figure>
        <span className="mt-auto flex flex-col gap-2">
          <RunHistory runs={runs} height={22} onPick={onPick} />
        </span>
        <Acts acts={acts} size={38} />
      </div>
    </section>
  )
}

/** A row in one of the home's lists: when, the name and its schedule, its last runs and a button. */
export function RoutineRow({
  clock,
  day,
  spin,
  name,
  sub,
  strip,
  faded,
  fresh,
  who,
  coin = who ? botById(who) : undefined,
  acts,
  onOpen,
  pickKey,
}: {
  /** The time it runs next, or nothing while it runs, is set up or is paused. */
  clock?: string
  day: string
  spin?: boolean
  name: string
  sub: string
  strip?: Run[]
  faded?: boolean
  fresh?: boolean
  /** Lineup's row wears the bot's face; the board's made-up rows name theirs. */
  who?: string
  coin?: Bot
  acts?: Act[]
  onOpen?: () => void
  /** Its key in the selection drawn above it: a hold picks the row. */
  pickKey?: string
}) {
  const pick = usePick(pickKey ?? "", onOpen)
  const pickable = pickKey !== undefined
  return (
    <div
      className={cn(
        "flex items-center gap-3",
        faded && !pick.picked && "opacity-80",
        fresh && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2",
      )}
    >
      <button
        type="button"
        {...(pickable ? pick.props : { onClick: onOpen })}
        className={cn(
          "-mx-2 my-0.5 flex min-w-0 flex-1 items-center gap-3 rounded-[18px] px-2 py-2 text-left",
          pickable && pick.picked && PICKED,
        )}
      >
        <span className="flex w-[76px] shrink-0 flex-col">
          {spin ? (
            <WorkSpinner tone={day === "Setting up" ? "info" : "green"} className="size-5" />
          ) : (
            clock && <span className="text-lg font-semibold tabular-nums">{clock}</span>
          )}
          <span className="text-xs text-muted-foreground">{day}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            {coin && <CoinFace coin={coin} size={20} />}
            <span className="truncate font-semibold">{name}</span>
          </span>
          <span className="block truncate text-sm text-muted-foreground">{sub}</span>
        </span>
      </button>
      {strip && <RunStrip runs={strip} label="Last 8 runs" height={16} />}
      {acts && <Acts acts={acts} />}
    </div>
  )
}

/** One fact about a routine on its page: what it is, its value and a line under it. */
export function RoutineFact({
  name,
  value,
  note,
}: {
  name: string
  value: ReactNode
  note?: string
}) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5">
      <span className="text-xs font-medium text-muted-foreground">{name}</span>
      <span className="font-semibold">{value}</span>
      {note && <span className="text-sm text-muted-foreground">{note}</span>}
    </div>
  )
}
