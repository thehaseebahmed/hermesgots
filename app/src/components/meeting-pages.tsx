/**
 * The parts of Meetings that both the board and the real place draw: a meeting page's header, the
 * page of one still on its way, the full-screen recorder, the upload choices, the ask chips, and the
 * bodies of the topic, transcript and answer sheets. They take words and numbers, never a store, so
 * the Storybook board and `screens/meetings-place.tsx` draw the same thing.
 */
import {
  CopyIcon,
  LoaderCircleIcon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
  type LucideIcon,
} from "lucide-react"
import type { ReactNode } from "react"

import { stepAt, stepNames, type PlanWork } from "@/lib/meeting-plan"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { KIND, stamp, type Moment, type Topic } from "./meetings-data"
import { MoreButton } from "./options-menu"
import { BackButton, HeadAction, PillButton } from "./page-frame"
import { useDevice } from "./responsive"
import { HeadCoin } from "./thread-bar"
import { StageList } from "./work-marks"

/** A meeting page's header: back, the bot that wrote it up, its title and when, then Copy and More. */
export function PageHead({
  coin,
  title,
  meta,
  backLabel,
  onBack,
  onProfile,
  onCopy,
  onMenu,
}: {
  coin: Bot
  title: string
  meta: string
  backLabel?: string
  onBack: () => void
  /** Opens the bot's profile from its coin. */
  onProfile?: () => void
  onCopy?: () => void
  onMenu: (button: HTMLElement) => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  return (
    <header
      className={cn("flex items-center gap-3", phone ? "px-3 py-2" : "px-7 pt-5 pb-2")}
    >
      <BackButton to={backLabel ?? "Meetings"} onClick={onBack} />
      {/* Where a start page's coin lands as a question opens this meeting. */}
      <HeadCoin bot={coin} size={phone ? 32 : 40} onProfile={onProfile} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-semibold">{title}</span>
        <span className="block truncate text-sm text-muted-foreground">{meta}</span>
      </span>
      {onCopy && (
        <HeadAction icon={CopyIcon} sound="none" onClick={onCopy}>
          Copy notes
        </HeadAction>
      )}
      <MoreButton label="Meeting options" onOpen={onMenu} />
    </header>
  )
}

/** A meeting still on its way, opened: the host's steps as a stepper, and what stopped it if it did. */
export function WorkPage({
  coin,
  title,
  meta,
  work: w,
  error,
  backLabel,
  onBack,
  onProfile,
  onMenu,
  onTryAgain,
}: {
  coin: Bot
  title: string
  meta: string
  work: PlanWork
  error?: string
  backLabel?: string
  onBack: () => void
  /** Opens the bot's profile from its coin. */
  onProfile?: () => void
  onMenu: (button: HTMLElement) => void
  onTryAgain: () => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const names = [...stepNames(w.audio), "Ready"]
  const at = stepAt(w)
  const doing =
    w.stage === "write" ? "writing it up" : w.stage === "upload" ? "uploading" : "transcribing"
  const big = w.failed
    ? "It stopped"
    : w.stage === "write"
      ? "Writing it up"
      : w.stage === "upload"
        ? "Uploading"
        : "Transcribing"
  const line = w.failed
    ? `While ${doing}, on ${coin.name}’s host`
    : w.stage === "transcribe"
      ? `${Math.max(0, w.part - 1)} of ${w.parts} parts done`
      : `${coin.name} is on it`
  return (
    <div className="flex flex-col">
      <PageHead coin={coin} title={title} meta={meta} backLabel={backLabel} onBack={onBack} onProfile={onProfile} onMenu={onMenu} />
      <div className={cn("flex max-w-[640px] flex-col gap-3", phone ? "p-4" : "px-7 py-6")}>
        <section
          className={cn(
            "flex flex-col gap-5 rounded-3xl p-5",
            w.failed
              ? "bg-destructive/5 ring-[1.5px] ring-destructive/30"
              : "bg-primary/6 dark:bg-success/8",
          )}
        >
          <span className="flex items-center gap-3">
            <CoinFace coin={coin} size={56} state={w.failed ? "idle" : "busy"} />
            <span className="flex flex-col gap-0.5">
              <span
                className={cn(
                  "text-[22px] font-semibold tracking-tight",
                  w.failed && "text-destructive-ink",
                )}
              >
                {big}
              </span>
              <span className="text-foreground/70">{line}</span>
            </span>
          </span>
          <StageList
            className="bg-transparent p-0"
            steps={names.map((t, i) => {
              const now = i === at
              return {
                t,
                done: i < at,
                now,
                tone: now && w.failed ? ("stopped" as const) : undefined,
                sub: !now
                  ? undefined
                  : w.stage === "transcribe"
                    ? w.failed
                      ? w.part > 1
                        ? `Stopped at part ${w.part} of ${w.parts}. Parts 1 to ${w.part - 1} are kept.`
                        : `Stopped at part 1 of ${w.parts}`
                      : `Part ${w.part} of ${w.parts}, 5 minutes each`
                    : w.stage === "write"
                      ? "Summary, decisions, to-dos, open questions and topics"
                      : w.stage === "upload"
                        ? `Sending it to ${coin.name}’s host`
                        : undefined,
              }
            })}
          />
          {w.failed && error && (
            <p className="rounded-2xl bg-background px-3 py-2.5 font-mono text-[13px] text-destructive-ink">
              {error}
            </p>
          )}
          {w.failed && (
            <PillButton dark size={44} className="self-start" onClick={onTryAgain}>
              Try again
            </PillButton>
          )}
        </section>
        <p className="px-1.5 text-sm text-muted-foreground">
          {w.failed
            ? `The recording stays safe on ${coin.name}’s host until it’s transcribed`
            : "You can close Gots. A push tells you when the notes are ready."}
        </p>
      </div>
    </div>
  )
}

/** Recording takes the whole frame: the bot's face breathing while it listens, the clock, Pause, End. */
export function Recording({
  coin,
  project,
  sec,
  paused,
  onPause,
  onEnd,
}: {
  coin: Bot
  project: string
  sec: number
  paused: boolean
  onPause: () => void
  onEnd: () => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  return (
    <div
      role="dialog"
      aria-label="Recording a meeting"
      className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-foreground px-6 text-background"
    >
      <span className="inline-flex h-9 items-center gap-2 rounded-full bg-background/12 px-3.5 text-sm font-medium">
        <span
          aria-hidden
          className={cn(
            "size-2 rounded-full",
            paused ? "bg-background/50" : "bg-destructive motion-safe:animate-pulse",
          )}
        />
        {paused ? "Paused" : "Recording"}
        <span className="text-background/60">· {project}</span>
      </span>
      <CoinFace
        coin={coin}
        size={phone ? 160 : 200}
        state={paused ? "idle" : "busy"}
        className={cn(paused && "opacity-55")}
      />
      <span
        role="timer"
        aria-label="Time recorded"
        className={cn(
          "font-mono leading-none font-medium tabular-nums",
          phone ? "text-[64px]" : "text-[84px]",
        )}
      >
        {stamp(sec)}
      </span>
      <p className="max-w-[420px] text-center text-pretty text-background/70">
        Keep this screen open. Leaving ends the recording and keeps it on this device. Up to 3
        hours.
      </p>
      <span className="flex gap-3">
        <button
          type="button"
          onClick={onPause}
          className="inline-flex h-14 items-center gap-2 rounded-full bg-background/12 px-6 font-semibold hover:bg-background/20"
        >
          {paused ? (
            <PlayIcon aria-hidden className="size-5 fill-current" />
          ) : (
            <PauseIcon aria-hidden className="size-5 fill-current" />
          )}
          {paused ? "Resume" : "Pause"}
        </button>
        <button
          type="button"
          onClick={onEnd}
          className="inline-flex h-14 items-center gap-2 rounded-full bg-destructive px-6 font-semibold whitespace-nowrap text-background hover:bg-destructive/90"
        >
          <SquareIcon aria-hidden className="size-4 fill-current" />
          End meeting
        </button>
      </span>
    </div>
  )
}

/** One of Upload's two choices: a recording or a transcript. */
export function ChoiceRow({
  icon: Icon,
  title,
  sub,
  kinds,
  off,
  onClick,
}: {
  icon: LucideIcon
  title: string
  sub: string
  kinds: string
  off?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-disabled={off || undefined}
      className={cn(
        "flex items-start gap-3 rounded-2xl p-4 text-left ring-1 ring-border hover:bg-accent",
        off && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"
      >
        <Icon className="size-5" />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-foreground/75">{sub}</span>
        <span className="text-sm text-muted-foreground">{kinds}</span>
      </span>
    </button>
  )
}

export function AskChip({
  icon: Icon,
  onClick,
  children,
}: {
  icon?: LucideIcon
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-11 items-center gap-1.5 rounded-full bg-muted px-3.5 text-sm font-medium whitespace-nowrap hover:bg-accent"
    >
      {Icon && <Icon aria-hidden className="size-4" />}
      {children}
    </button>
  )
}

/**
 * One topic in its sheet: the summary, the quote, its moments and the lines it covers, with the line
 * at `focus` lit. `onLine`, where given, makes each line a button (to play from it).
 */
export function TopicBody({
  topic: tp,
  moments,
  focus,
  onFocus,
  onLine,
  player,
}: {
  topic: Topic
  moments: Moment[]
  focus: number
  onFocus: (at: number) => void
  onLine?: (at: number) => void
  player?: ReactNode
}) {
  const here = moments.filter((m) => m.at >= tp.s && m.at < tp.e)
  let lit = -1
  tp.lines.forEach(([at], i) => {
    if (at <= focus) lit = i
  })
  return (
    <>
      {tp.summary && <p className="leading-relaxed">{tp.summary}</p>}
      {tp.quote && (
        <blockquote className="border-l-[3px] border-primary pl-3 text-lg italic dark:border-success">
          “{tp.quote}”
        </blockquote>
      )}
      {player}
      {here.length > 0 && (
        <span className="flex flex-col gap-1.5">
          {here.map((m) => {
            const Icon = KIND[m.k].icon
            return (
              <button
                key={m.t + m.at}
                type="button"
                onClick={() => onFocus(m.at)}
                className="flex min-h-11 items-center gap-2.5 rounded-2xl bg-muted px-3 text-left text-sm hover:bg-accent"
              >
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-background",
                    KIND[m.k].fill,
                  )}
                >
                  <Icon className="size-3.5" />
                </span>
                <span className="flex-1">{m.t}</span>
                <span className="font-mono text-xs text-muted-foreground">{stamp(m.at)}</span>
              </button>
            )
          })}
        </span>
      )}
      <h3 className="text-sm font-semibold text-muted-foreground">What was said</h3>
      <div className="flex flex-col gap-0.5">
        {tp.lines.map(([at, t], i) => {
          const look = cn(
            "flex gap-3 rounded-xl px-2 py-1.5 text-left",
            i === lit && focus > tp.s && "bg-primary/12 dark:bg-success/15",
            onLine && "min-h-11 hover:bg-accent",
          )
          const body = (
            <>
              <span className="w-14 shrink-0 font-mono text-[13px] text-muted-foreground">
                {stamp(at)}
              </span>
              <span>{t}</span>
            </>
          )
          return onLine ? (
            <button
              key={`${at}${i}`}
              type="button"
              aria-label={`Play from ${stamp(at)}: ${t}`}
              onClick={() => onLine(at)}
              className={look}
            >
              {body}
            </button>
          ) : (
            <span key={`${at}${i}`} className={look}>
              {body}
            </span>
          )
        })}
        {!tp.lines.length && (
          <p className="text-sm text-muted-foreground">Nothing was said in this part</p>
        )}
      </div>
    </>
  )
}

/** Every line with its time, under its topic; a time opens its topic there. */
export function TranscriptBody({
  topics,
  onLine,
}: {
  topics: Topic[]
  onLine: (topic: number, at: number) => void
}) {
  return (
    <>
      <p className="text-sm text-muted-foreground">
        The transcript doesn’t say who spoke. Tap a time to see its topic.
      </p>
      {topics.map((z, i) => (
        <div key={`${z.t}${z.s}`} className="flex flex-col gap-0.5">
          <h3 className="text-sm font-semibold">{z.t}</h3>
          {z.lines.map(([at, t], n) => (
            <button
              key={`${at}${n}`}
              type="button"
              onClick={() => onLine(i, at)}
              className="flex min-h-11 gap-3 rounded-xl px-2 py-2 text-left hover:bg-accent"
            >
              <span className="w-14 shrink-0 font-mono text-[13px] text-muted-foreground">
                {stamp(at)}
              </span>
              <span>{t}</span>
            </button>
          ))}
        </div>
      ))}
    </>
  )
}

/** A question, as the right-hand bubble. */
export const Asked = ({ children }: { children: ReactNode }) => (
  <p className="max-w-[85%] self-end rounded-[22px] bg-(--hub-soft) px-4 py-2.5">{children}</p>
)

export const Thinking = () => (
  <span className="flex items-center gap-2 text-sm text-muted-foreground">
    <LoaderCircleIcon aria-hidden className="size-4 motion-safe:animate-spin" />
    Thinking…
  </span>
)

/** An answer, with the times it rests on as buttons. */
export function Answer({
  text,
  at,
  onStamp,
}: {
  text: string
  at: number[]
  onStamp: (at: number) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="leading-relaxed whitespace-pre-line">{text}</p>
      {at.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {at.map((s) => (
            <button
              key={s}
              type="button"
              aria-label={`Go to ${stamp(s)}`}
              onClick={() => onStamp(s)}
              className="inline-flex h-11 items-center"
            >
              <span className="inline-flex h-7 items-center rounded-full bg-muted px-2.5 font-mono text-xs hover:bg-accent">
                {stamp(s)}
              </span>
            </button>
          ))}
        </span>
      )}
    </div>
  )
}

/** A short list to pick one from: who writes it up, or which project. */
export function PickList({
  label,
  options,
}: {
  label: string
  options: { k: string; t: string; sub?: string; on: boolean; go: () => void }[]
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      {options.map((o) => (
        <button
          key={o.k}
          type="button"
          role="radio"
          aria-checked={o.on}
          onClick={o.go}
          className={cn(
            "flex min-h-14 items-center gap-3 rounded-2xl p-3 text-left",
            o.on ? "bg-muted ring-[1.5px] ring-foreground" : "ring-1 ring-border",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "size-[18px] shrink-0 rounded-full ring-foreground",
              o.on ? "ring-[5px]" : "ring-[1.5px] ring-muted-foreground",
            )}
          />
          <span>
            <span className="block text-sm font-semibold">{o.t}</span>
            {o.sub && <span className="block text-sm text-muted-foreground">{o.sub}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}
