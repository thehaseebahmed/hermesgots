/**
 * The pieces of the Meetings board: a meeting on its way with its steps, a
 * to-do from a meeting, a meeting's card with its topic strip and tally, and the strip of how a
 * meeting went with each moment pinned where it was said.
 */
import { CheckIcon, LoaderCircleIcon } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"
import { PillButton } from "./page-frame"
import { PICKED, usePick } from "./selection"
import {
  KIND,
  KIND_ORDER,
  ownerOf,
  stamp,
  topicTint,
  type Moment,
  type MomentKind,
  type Topic,
} from "./meetings-data"
import { GREEN_FILL, GREEN_TEXT } from "./work-marks"

/** The notes page's summary, topics and transcript while the written content reads. */
export function NotesSkeleton({ label, phone }: { label: string; phone: boolean }) {
  return (
    <div
      role="status"
      data-skeleton="notes"
      className={cn(
        "m-skeleton grid gap-5",
        phone ? "grid-cols-1 p-4" : "px-7 py-6",
        !phone && "grid-cols-[1fr_340px]",
      )}
    >
      <span className="sr-only">{label}</span>
      <div className="flex min-w-0 flex-col gap-6">
        <section
          aria-hidden
          className="flex flex-col gap-3 rounded-3xl bg-card p-5 ring-1 ring-border/40"
        >
          <span className="m-skeleton-block h-3 w-40 rounded-full" />
          <span className="m-skeleton-block h-5 w-full rounded-full" />
          <span className="m-skeleton-block h-5 w-11/12 rounded-full" />
          <span className="m-skeleton-block h-5 w-2/3 rounded-full" />
          <div className="flex gap-2 pt-1">
            {[0, 1, 2].map((i) => (
              <span key={i} className="m-skeleton-block h-7 w-16 rounded-full" />
            ))}
          </div>
        </section>
        <section aria-label="How it went" className="flex flex-col gap-3">
          <span className="flex items-baseline gap-2">
            <h2 className="font-semibold">How it went</h2>
            <span className="m-skeleton-block h-3 w-20 rounded-full" />
          </span>
          <div aria-hidden className="m-skeleton-block h-28 rounded-2xl" />
        </section>
        <section aria-label="Notes" className="flex flex-col gap-2">
          <span className="m-skeleton-block h-5 w-24 rounded-full" />
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden className="flex items-start gap-3 rounded-2xl bg-card p-3">
              <span className="m-skeleton-block size-5 shrink-0 rounded-md" />
              <span className="flex flex-1 flex-col gap-1.5">
                <span className="m-skeleton-block h-4 w-2/3 rounded-full" />
                <span className="m-skeleton-block h-3 w-1/2 rounded-full" />
              </span>
            </div>
          ))}
        </section>
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <section aria-label="Topics" className="flex flex-col gap-1">
          <h2 className="pb-1 font-semibold">Topics</h2>
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden className="flex gap-3 rounded-2xl p-2">
              <span className="m-skeleton-block w-1.5 shrink-0 rounded-full" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="m-skeleton-block h-3 w-24 rounded-full" />
                <span className="m-skeleton-block h-4 w-3/4 rounded-full" />
              </span>
            </div>
          ))}
        </section>
        <section aria-label="Transcript" className="flex flex-col gap-2 rounded-3xl bg-muted p-4">
          <h2 className="font-semibold">Transcript</h2>
          <p className="text-sm text-foreground/70">
            Every line with its time. It doesn’t say who spoke.
          </p>
          <PillButton size={38} className="self-start bg-background" disabled>
            Read the transcript
          </PillButton>
        </section>
      </div>
    </div>
  )
}

export interface Step {
  t: string
  /** How far along it is, 0 to 1. */
  fill: number
  now?: boolean
  done?: boolean
}

/**
 * A meeting still on its way: its steps as bars, what it is doing now in words, and the one thing to
 * press when it stopped or never left this device.
 */
export function WorkCard({
  title,
  sub,
  state,
  steps,
  failed,
  local,
  spin,
  act,
  onAct,
  onOpen,
}: {
  title: string
  sub: string
  state: string
  steps: Step[]
  failed?: boolean
  /** Recorded here and not sent yet. */
  local?: boolean
  spin?: boolean
  act?: string
  onAct?: () => void
  onOpen?: () => void
}) {
  return (
    <article
      className={cn(
        "flex flex-col gap-3 rounded-3xl p-4",
        failed ? "bg-destructive/5 ring-[1.5px] ring-destructive/35" : "bg-card ring-1 ring-border",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="-m-2 flex flex-col gap-0.5 rounded-2xl p-2 text-left"
      >
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-muted-foreground">{sub}</span>
      </button>
      {steps.length > 0 && (
        <div className="flex gap-2">
          {steps.map((s) => (
            <span key={s.t} className="flex flex-1 flex-col gap-1">
              <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                <span
                  className={cn(
                    "block h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500",
                    s.now && failed ? "bg-destructive" : GREEN_FILL,
                  )}
                  style={{ width: `${Math.round(s.fill * 100)}%` }}
                />
              </span>
              <span
                className={cn(
                  "text-xs",
                  s.now ? "font-semibold" : "text-muted-foreground",
                  s.now && (failed ? "text-destructive-ink" : GREEN_TEXT),
                  s.done && "text-foreground/75",
                )}
              >
                {s.t}
              </span>
            </span>
          ))}
        </div>
      )}
      <span className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "flex items-center gap-1.5 text-sm font-medium",
            failed ? "text-destructive-ink" : local ? "text-foreground/75" : GREEN_TEXT,
          )}
        >
          {spin && <LoaderCircleIcon aria-hidden className="size-4 motion-safe:animate-spin" />}
          {state}
        </span>
        {act && (
          <PillButton dark size={38} onClick={onAct} label={`${act}: ${title}`}>
            {act}
          </PillButton>
        )}
      </span>
    </article>
  )
}

/** One to-do from a meeting: a tick, who it's for, and the meeting and moment it came from. */
export function TodoRow({
  todo,
  from,
  canStart,
  onTick,
  onOpen,
  onStart,
}: {
  todo: Moment
  from: string
  canStart?: boolean
  onTick?: () => void
  onOpen?: () => void
  onStart?: () => void
}) {
  return (
    <div className={cn("flex items-center gap-2 py-1.5", !onTick && "pl-2")}>
      {onTick && (
        <button
          type="button"
          aria-label={`Mark done: ${todo.t}`}
          onClick={onTick}
          className="group inline-flex size-11 shrink-0 items-center justify-center rounded-full"
        >
          <span className="inline-flex size-6 items-center justify-center rounded-full ring-[1.5px] ring-info group-hover:bg-info/10">
            <CheckIcon
              aria-hidden
              className="size-3.5 text-info opacity-0 group-hover:opacity-100"
            />
          </span>
        </button>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-medium">{todo.t}</span>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className={todo.owner ? "text-foreground/80" : "text-muted-foreground"}>
            {ownerOf(todo)}
          </span>
          <button
            type="button"
            onClick={onOpen}
            className="group/chip -my-2 inline-flex h-11 max-w-full items-center"
          >
            <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-muted px-2.5 text-[13px] group-hover/chip:bg-accent">
              <span className="truncate">{from}</span>
              {todo.at >= 0 && (
                <span className="font-mono text-xs text-muted-foreground">{stamp(todo.at)}</span>
              )}
            </span>
          </button>
        </span>
      </div>
      {canStart && (
        <PillButton onClick={onStart} label={`Start a Code session: ${todo.t}`}>
          Start
        </PillButton>
      )}
    </div>
  )
}

/** How many decisions, to-dos and open questions a meeting left, each in its own colour. */
export function Tally({ moments, className }: { moments: Moment[]; className?: string }) {
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)}>
      {KIND_ORDER.map((k) => {
        const n = moments.filter((m) => m.k === k).length
        if (!n) return null
        const look = KIND[k]
        const Icon = look.icon
        return (
          <span
            key={k}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium",
              look.soft,
              look.text,
            )}
          >
            <Icon aria-hidden className="size-3.5" />
            {n} {n === 1 ? look.one : look.many}
          </span>
        )
      })}
    </span>
  )
}

/** A meeting's topics as one thin bar, each as wide as the time it took. */
export function TopicBar({ topics, className }: { topics: Topic[]; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex h-1.5 gap-[3px] overflow-hidden rounded-full", className)}
    >
      {topics.map((tp, i) => (
        <span
          key={tp.t}
          className={cn("h-full rounded-full", topicTint(i))}
          style={{ flex: tp.e - tp.s }}
        />
      ))}
    </span>
  )
}

/** A meeting on the home: when and how long, its title, two lines of summary, its strip and tally. */
export function MeetingCard({
  meta,
  title,
  summary,
  topics,
  moments,
  fresh,
  onOpen,
  pickKey,
}: {
  meta: string
  title: string
  summary: string
  topics: Topic[]
  moments: Moment[]
  fresh?: boolean
  onOpen?: () => void
  /** Its key in the selection drawn above it: a hold picks the card. */
  pickKey?: string
}) {
  const pick = usePick(pickKey ?? "", onOpen)
  const pickable = pickKey !== undefined
  return (
    <button
      type="button"
      {...(pickable ? pick.props : { onClick: onOpen })}
      className={cn(
        "flex flex-col gap-2.5 rounded-3xl bg-card p-4 text-left ring-1 ring-border hover:bg-accent/40",
        fresh && "motion-safe:animate-in motion-safe:fade-in",
        pickable && pick.picked && PICKED,
      )}
    >
      <span className="text-sm text-muted-foreground">{meta}</span>
      <span className="text-[17px] font-semibold">{title}</span>
      <span className="line-clamp-2 text-sm text-foreground/75">{summary}</span>
      <TopicBar topics={topics} />
      <Tally moments={moments} />
    </button>
  )
}

/**
 * How a meeting went: its topics as blocks along the bottom, and each moment pinned above the second
 * it was said. A block opens its topic, a pin opens the transcript at its moment.
 */
export function HowItWent({
  len,
  topics,
  moments,
  wide,
  onTopic,
  onMoment,
}: {
  len: number
  topics: Topic[]
  moments: Moment[]
  wide: boolean
  onTopic?: (i: number) => void
  onMoment?: (m: Moment) => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative h-[30px]">
        {moments
          .filter((m) => m.at >= 0)
          .map((m) => {
            const look = KIND[m.k]
            const Icon = look.icon
            const left = Math.min(97, Math.max(3, (m.at / len) * 100))
            return (
              <button
                key={`${m.k}${m.at}${m.t}`}
                type="button"
                aria-label={`${look.name} at ${stamp(m.at)}: ${m.t}`}
                onClick={() => onMoment?.(m)}
                className={cn(
                  "absolute top-0 inline-flex size-[26px] -translate-x-1/2 items-center justify-center rounded-full text-background ring-2 ring-background",
                  look.fill,
                )}
                style={{ left: `${left}%` }}
              >
                <Icon aria-hidden className="size-3.5" />
              </button>
            )
          })}
      </div>
      <div className="flex h-10 gap-[3px]">
        {topics.map((tp, i) => (
          <button
            key={tp.t}
            type="button"
            aria-label={`${tp.t}, ${stamp(tp.s)} to ${stamp(tp.e)}`}
            onClick={() => onTopic?.(i)}
            className={cn(
              "min-w-0 truncate rounded-xl px-2 text-left text-xs font-medium",
              topicTint(i, "block"),
              i % 2 ? GREEN_TEXT : "text-foreground",
            )}
            style={{ flex: tp.e - tp.s }}
          >
            {wide ? tp.t : ""}
          </button>
        ))}
      </div>
      <span className="flex justify-between font-mono text-xs text-muted-foreground">
        <span>00:00</span>
        <span>{stamp(len)}</span>
      </span>
    </div>
  )
}

/** One of Decided, To do and Left open on a meeting's page: its moments, each with its time. */
export function MomentSection({
  kind,
  items,
  children,
}: {
  kind: MomentKind
  items: { m: Moment; extra?: ReactNode; onOpen?: () => void }[]
  children?: ReactNode
}) {
  const look = KIND[kind]
  const Icon = look.icon
  if (!items.length) return null
  return (
    <section aria-label={look.name} className="flex flex-col gap-1">
      <h2 className={cn("flex items-center gap-2 text-[15px] font-semibold", look.text)}>
        <span
          aria-hidden
          className={cn(
            "inline-flex size-5 items-center justify-center rounded-full text-background",
            look.fill,
          )}
        >
          <Icon className="size-3" />
        </span>
        {look.name}
        <span className="font-medium text-muted-foreground tabular-nums">{items.length}</span>
      </h2>
      <div className="flex flex-col divide-y divide-border">
        {items.map(({ m, extra, onOpen }) => (
          <div key={m.t + m.at} className="flex items-center gap-3 py-2">
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span>{m.t}</span>
              <span className="flex items-center gap-2 text-sm">
                {m.at >= 0 ? (
                  <button
                    type="button"
                    onClick={onOpen}
                    aria-label={`Go to ${stamp(m.at)} in the meeting`}
                    className="-my-2 -ml-1 inline-flex h-11 items-center rounded-lg px-1 font-mono text-[13px] text-muted-foreground hover:bg-accent"
                  >
                    {stamp(m.at)}
                  </button>
                ) : (
                  <span className="text-[13px] text-muted-foreground">No source</span>
                )}
                {kind === "todo" && (
                  <span className={m.owner ? "text-foreground/75" : "text-muted-foreground"}>
                    {ownerOf(m)}
                  </span>
                )}
              </span>
            </span>
            {extra}
          </div>
        ))}
      </div>
      {children}
    </section>
  )
}
