/**
 * The pieces of Usage beside its tanks: a limit's meter and its lines, everything one account
 * reports, the week you drag through, and the sidebar's button. They draw whatever windows and facts
 * an account carries, so a new provider is one more tank and never a new shape.
 */
import { PauseIcon, PlayIcon } from "lucide-react"

import { dateWords } from "@/lib/format"
import { reducedMotion } from "@/lib/motion"
import {
  AHEAD_MS,
  calledOf,
  leftOf,
  whenWords,
  outSpans,
  paceOf,
  refillWords,
  standingOf,
  waitWords,
  type Standing,
  type UsageAccount,
  type UsageWindow,
} from "@/lib/provider-usage"
import { cn } from "@/lib/utils"
import { botById, type Bot } from "./bots"
import { PillButton } from "./page-frame"
import { ProviderMark } from "./provider-marks"
import { tintStyle } from "./usage-tank"
import { HOUR, HOURS, midnights, placeOf, type Week } from "./use-week"

// oxlint-disable-next-line react/only-export-components
export const LEFT_INK: Record<Standing, string> = {
  room: "",
  low: "text-warning-ink",
  out: "text-destructive-ink",
}

/**
 * What is left of one limit, in its provider's colour, draining to the left as it is spent. The
 * notch is where an even pace would have it now: a fill that stops short of its notch is going
 * faster than the window lasts.
 */
function UsageMeter({ window, now }: { window: UsageWindow; now: number }) {
  const left = leftOf(window)
  const out = standingOf(window) === "out"
  const pace = out ? undefined : paceOf(window, now)
  return (
    <div
      role="meter"
      aria-label={window.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={left}
      aria-valuetext={`${left}% left`}
      className="relative h-1.5"
    >
      <span
        className={cn(
          "absolute inset-0 overflow-hidden rounded-full",
          out ? "bg-destructive/30" : "bg-(--tint)/20",
        )}
      >
        <span className="block h-full rounded-full bg-(--tint)" style={{ width: `${left}%` }} />
      </span>
      {pace && (
        <span
          aria-hidden
          data-pace
          className="absolute -inset-y-[3px] w-[3px] -translate-x-1/2 rounded-full bg-foreground ring-2 ring-background"
          style={{ left: `${Math.min(99, Math.max(1, pace.evenLeft))}%` }}
        />
      )}
    </div>
  )
}

/** One limit: its name and what is left, its meter, then when it refills or runs out. */
export function WindowLine({ window, now }: { window: UsageWindow; now: number }) {
  const { resetsAt, detail, label } = window
  const runsOutAt = paceOf(window, now)?.runsOutAt
  const when = resetsAt ? refillWords(resetsAt, now) : detail
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="min-w-0 truncate font-medium">{label}</span>
        <span className={cn("shrink-0 font-semibold tabular-nums", LEFT_INK[standingOf(window)])}>
          {leftOf(window)}%
        </span>
      </div>
      <UsageMeter window={window} now={now} />
      <div className="flex flex-wrap justify-between gap-x-3 text-[13px] text-muted-foreground tabular-nums">
        {when && <span>{when}</span>}
        {runsOutAt && (
          <span className="text-warning-ink">Runs out {whenWords(runsOutAt, now)}</span>
        )}
      </div>
    </li>
  )
}

/** Why an account's numbers are missing or old, in words. */
function problemWords({ problem, readAt, name }: UsageAccount, now: number): string {
  if (problem === "throttled")
    return readAt
      ? `${name} is limiting checks. Read at ${whenWords(readAt, now)}.`
      : `${name} is limiting checks.`
  return problem === "key" ? "An API key has no limits to show." : "Couldn’t read this account."
}

/** Everything one account reports: who it is, every limit in the provider's order, then its money. */
export function AccountLimits({
  account,
  now,
  showBots = true,
  wide,
  botOf = botById,
  onRetry,
}: {
  account: UsageAccount
  now: number
  /** Sets the limits side by side, where the account has the width of the screen to itself. */
  wide?: boolean
  /** Names the bots on this login; off where one bot's accounts are all there is. */
  showBots?: boolean
  /** Resolves a bot's id to the name it is called; the sample bots where left out. */
  botOf?: (id: string) => Bot
  onRetry?: () => void
}) {
  const { windows, facts, problem, plan, provider, name, tag, login } = account
  // The login only where the provider has another account to take this one for.
  const sub = [tag && login, plan, showBots && account.bots.map((id) => botOf(id).name).join(", ")]
    .filter(Boolean)
    .join(" · ")
  return (
    <section
      aria-label={calledOf(account)}
      data-account={account.id}
      className="flex flex-col gap-3.5"
      style={tintStyle(provider, account.twin)}
    >
      <header className="flex items-center gap-2.5">
        <ProviderMark slug={provider} name={name} className="size-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] leading-tight font-semibold">{name}</h2>
          {sub && <p className="text-[13px] wrap-anywhere text-muted-foreground">{sub}</p>}
        </div>
      </header>
      {problem && <p className="text-sm text-muted-foreground">{problemWords(account, now)}</p>}
      {problem === "failed" && (
        <PillButton
          size={44}
          onClick={onRetry}
          label={`Try ${calledOf(account)} again`}
          className="self-start"
        >
          Try again
        </PillButton>
      )}
      {windows.length > 0 && (
        <ul
          className={cn(
            wide
              ? "grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-8 gap-y-5"
              : "flex flex-col gap-3.5",
          )}
        >
          {windows.map((window) => (
            <WindowLine key={window.label} window={window} now={now} />
          ))}
        </ul>
      )}
      {facts.length > 0 && (
        <dl className={cn("flex", wide ? "flex-wrap gap-x-8 gap-y-2" : "flex-col gap-1.5")}>
          {facts.map(({ label, value }) => (
            <div
              key={label}
              className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"
            >
              <dt className="font-medium">{label}</dt>
              <dd className="font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

/** Plays the week, or stops it; not offered under reduced motion, where dragging still works. */
function PlayButton({ week }: { week: Week }) {
  if (reducedMotion()) return null
  const Icon = week.playing ? PauseIcon : PlayIcon
  return (
    <button
      type="button"
      aria-label={week.playing ? "Pause" : "Play the week"}
      onClick={week.play}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background hover:bg-foreground/90"
    >
      <Icon aria-hidden className={cn("size-4 fill-current", !week.playing && "translate-x-px")} />
    </button>
  )
}

/** The moment picked, how far off it is, and the way back to now. */
function WeekMoment({ week }: { week: Week }) {
  const { hour, at, now } = week
  return (
    <div className="flex h-11 min-w-0 flex-1 items-center gap-2 px-1">
      <p className="min-w-0 flex-1 truncate text-[15px] tabular-nums">
        <span className="font-semibold">{hour ? whenWords(at, now) : "Now"}</span>
        <span className="text-muted-foreground">
          {hour ? ` · in ${waitWords(at - now)}, at this pace` : " · drag to look ahead"}
        </span>
      </p>
      {hour > 0 && (
        <PillButton size={44} onClick={() => week.go(0)} label="Back to now">
          Now
        </PillButton>
      )}
    </div>
  )
}

/** The names of the days, each under the middle of its day. */
function DayNames({ now }: { now: number }) {
  return midnights(now)
    .map((day) => day + 12 * HOUR)
    .filter((noon) => noon <= now + AHEAD_MS)
    .map((noon) => (
      <span key={noon} className="absolute -translate-x-1/2" style={{ left: placeOf(noon, now) }}>
        {dateWords(noon, undefined, { weekday: "short" })}
      </span>
    ))
}

/**
 * The week ahead as a track you drag, or play. Each stretch an account would spend empty is marked on
 * it in that account's colour, so the trouble shows before you go looking for it.
 */
export function WeekAhead({ accounts, week }: { accounts: UsageAccount[]; week: Week }) {
  const { now } = week
  const dry = accounts
    .map((account) => ({ account, spans: outSpans(account, now) }))
    .filter(({ spans }) => spans.length > 0)
  // Each account that runs out has a stripe of its own, so two out at once both show.
  const stripe = Math.max(3, 8 / Math.max(1, dry.length))
  const spans = dry.flatMap(({ account, spans: own }, i) =>
    own.map((span) => ({ ...span, account, offset: (i - (dry.length - 1) / 2) * (stripe + 1) })),
  )
  return (
    <section aria-label="The week ahead" className="flex flex-col gap-1">
      <WeekMoment week={week} />
      <div className="flex items-start gap-2">
        <PlayButton week={week} />
        <div className="relative min-w-0 flex-1">
          {/* Inset by half the thumb, so a moment on the track is under the thumb that names it. */}
          <div aria-hidden className="pointer-events-none absolute inset-x-3 top-0 h-11">
            <span className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-foreground/10" />
            {spans.map(({ account, from, to, offset }) => (
              <span
                key={`${account.id} ${from}`}
                data-out={account.id}
                className="absolute -translate-y-1/2 rounded-full bg-(--tint)"
                style={{
                  top: `calc(50% + ${offset}px)`,
                  height: stripe,
                  ...tintStyle(account.provider, account.twin),
                  left: placeOf(from, now),
                  right: `calc(100% - ${placeOf(Math.min(to, now + AHEAD_MS), now)})`,
                }}
              />
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={HOURS}
            value={week.hour}
            onChange={(e) => week.go(Number(e.target.value))}
            aria-label="Look ahead"
            aria-valuetext={week.hour ? whenWords(week.at, now) : "Now"}
            className={cn(
              "relative block h-11 w-full cursor-grab touch-pan-y appearance-none rounded-full bg-transparent outline-none active:cursor-grabbing",
              "[&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-background [&::-webkit-slider-thumb]:bg-foreground",
              "[&::-moz-range-thumb]:size-[18px] [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-background [&::-moz-range-thumb]:bg-foreground",
              "focus-visible:ring-3 focus-visible:ring-ring",
            )}
          />
          <div aria-hidden className="relative mx-3 h-4 text-xs text-muted-foreground">
            <DayNames now={now} />
          </div>
        </div>
      </div>
    </section>
  )
}

/** The way to Usage from the sidebar. */
export interface UsageEntry {
  current?: boolean
  onOpen?: () => void
}

/** Usage's own mark: a bot afloat, as the tanks draw it. It bobs under a pointer. */
export function AfloatIcon({ className }: { className?: string }) {
  const moves = "transition-transform duration-300 ease-out motion-reduce:transition-none"
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("overflow-visible", className)}
    >
      <g
        className={cn(
          moves,
          "origin-center motion-safe:group-hover/usage:-translate-y-0.5 motion-safe:group-hover/usage:-rotate-12",
        )}
      >
        <path d="M7.4 12.6a5.6 5.6 0 1 1 9.2 0" />
        <path d="M10.2 8.6v1M13.8 8.6v1" />
      </g>
      <path
        d="M1.5 16.6c1.75-1.6 3.5-1.6 5.25 0s3.5 1.6 5.25 0 3.5-1.6 5.25 0 3.5 1.6 5.25 0M1.5 21c1.75-1.6 3.5-1.6 5.25 0s3.5 1.6 5.25 0 3.5-1.6 5.25 0 3.5 1.6 5.25 0"
        className={cn(moves, "motion-safe:group-hover/usage:translate-x-0.5")}
      />
    </svg>
  )
}

/**
 * Usage's button beside the Settings cog, in the cog's weight. It says nothing about how accounts
 * stand: a chat says so where it matters (`usage-chat.tsx`).
 */
export function UsageButton({ current, onOpen }: UsageEntry) {
  return (
    <button
      type="button"
      aria-label="Usage"
      aria-current={current ? "page" : undefined}
      onClick={onOpen}
      className={cn(
        "group/usage inline-flex size-11 shrink-0 items-center justify-center rounded-full",
        current ? "bg-(--hub-soft) text-(--hub-fg)" : "text-muted-foreground hover:bg-accent",
      )}
    >
      <AfloatIcon className="size-5.5" />
    </button>
  )
}
