/**
 * An open thread's header, the same for a chat thread and a coding session on every screen: three
 * floating pieces over a fade, as the hub's own header floats, so the log scrolls up under them.
 * Back on the left, the bot's coin and the thread's title in the middle, the thread's menu on the
 * right. Where the surface hands it `onProfile`, the coin is a button that opens the bot's profile
 * with the face morph (`data-bot-face`). A coding session's progress ring wraps its coin; on a
 * phone the pill's title and line are a button that opens the work sheet and its line says what is
 * happening.
 */
import { ArrowLeftIcon, EllipsisIcon } from "lucide-react"
import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { reducedMotion, useCoinFlying } from "@/lib/motion"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { FloatButton } from "./float-button"
import { CountBadge } from "./status-marks"

/** A code session's header ring, line and dot, and the press that opens its work sheet. */
export interface ThreadProgress {
  /** Done ÷ total, or null where there is no fraction to fill. */
  frac: number | null
  /** A quarter arc turning while the bot works with no to-dos yet. */
  spin: boolean
  line: string
  lineTone: "muted" | "info" | "green" | "danger"
  dot: "green" | "red" | null
  /** Read out as the phone button's accessible name. */
  label: string
  /** Opens the work sheet from a phone's pill. */
  open: () => void
}

const LINE_TONE: Record<ThreadProgress["lineTone"], string> = {
  muted: "text-muted-foreground",
  info: "text-info-ink",
  green: "text-success-ink font-semibold",
  danger: "text-destructive-ink font-semibold",
}

/** The line's colour and weight for a progress tone, shared with the Screens prototype. */
// oxlint-disable-next-line react/only-export-components
export const progressLineClass = (tone: ThreadProgress["lineTone"]) => LINE_TONE[tone]

/** How long the pill takes to glide to its new width: `--dur-short4` in `src/index.css`. */
export const PILL_RESIZE_MS = 200

/**
 * The header pill keeps its own width, sized to its coin, title and line. When a new title, line or
 * progress line changes that width, it glides from the old width to the new one on the standard
 * curve instead of snapping, and reduced motion snaps.
 */
function usePillResize(key: string) {
  const pill = useRef<HTMLElement | null>(null)
  const last = useRef<{ el: HTMLElement; key: string; width: number } | null>(null)
  const running = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const el = pill.current
    if (!el) return
    const before = last.current
    if (!before || before.el !== el) {
      running.current?.cancel()
      running.current = null
      last.current = { el, key, width: el.getBoundingClientRect().width }
      return
    }
    if (before.key === key) return
    running.current?.cancel()
    running.current = null
    const width = el.getBoundingClientRect().width
    last.current = { el, key, width }
    if (width === before.width || reducedMotion() || typeof el.animate !== "function") return
    const easing =
      getComputedStyle(document.documentElement).getPropertyValue("--ease-standard").trim() ||
      "cubic-bezier(0.2, 0, 0, 1)"
    running.current = el.animate(
      [{ width: `${before.width}px` }, { width: `${width}px` }],
      { duration: PILL_RESIZE_MS, easing },
    )
  }, [key])
  return useCallback((el: HTMLElement | null) => {
    pill.current = el
  }, [])
}

/** The 36px progress ring round a 28px coin, and the dot that says how a pull request's checks stand. */
export function ProgressRing({
  progress,
  bot,
}: {
  progress: Pick<ThreadProgress, "frac" | "spin" | "dot">
  bot: Bot
}) {
  const r = 16.5
  const c = 2 * Math.PI * r
  const frac = progress.frac === null ? null : Math.min(1, Math.max(0, progress.frac))
  return (
    <span className="relative inline-flex size-9 shrink-0 items-center justify-center">
      <svg
        aria-hidden
        viewBox="0 0 36 36"
        className="absolute inset-0 size-full -rotate-90"
        fill="none"
      >
        <circle cx="18" cy="18" r={r} strokeWidth="1.5" className="stroke-muted" />
        <circle
          data-progress-arc
          cx="18"
          cy="18"
          r={r}
          strokeWidth="1.5"
          strokeLinecap="round"
          className={cn(
            "stroke-success dark:stroke-success-ink",
            progress.spin
              ? "motion-safe:animate-spin motion-safe:[animation-duration:1.2s]"
              : "transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none",
          )}
          style={{
            strokeDasharray: progress.spin ? `${c / 4} ${c}` : `${c}`,
            strokeDashoffset: progress.spin ? 0 : frac === null ? c : c * (1 - frac),
            transformOrigin: "18px 18px",
          }}
        />
      </svg>
      {progress.dot && (
        <span
          aria-hidden
          data-progress-dot={progress.dot}
          className={cn(
            "absolute -top-px -right-px size-[11px] rounded-full ring-2 ring-background",
            progress.dot === "green" ? "bg-success" : "bg-destructive",
          )}
        />
      )}
      <CoinFace coin={bot} size={28} />
    </span>
  )
}

/**
 * The title side of a phone header pill: its box fills the pill's height and rounded right end, so
 * the press layer lights the whole title side out to the pill's border. `offset` carries the
 * negative margin and matching padding that reach the coin's press edge without moving the words.
 */
export function PillTitleButton({
  label,
  onClick,
  offset,
  children,
}: {
  /** Read out as the button's accessible name. */
  label: string
  onClick: () => void
  /** The classes that join the box to the coin's press edge. */
  offset: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex h-12 min-w-0 flex-1 items-center rounded-r-full py-1.5 pr-4 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        offset,
      )}
    >
      {children}
    </button>
  )
}

export function ThreadBar({
  bot,
  title,
  line,
  lineTone = "muted",
  progress,
  backTo,
  onBack,
  elsewhere = 0,
  onMenu,
  onProfile,
  phone,
  children,
}: {
  bot: Bot
  title: string
  /** A short line under the title: what it waits on, or a session's project and branch. */
  line?: string
  /** `info` for what the thread waits on, `mono` for a project and branch. */
  lineTone?: "muted" | "info" | "mono" | "green" | "danger"
  /** A code session's ring, line and dot; on a phone it turns the pill into a button. */
  progress?: ThreadProgress | null
  /** Where back goes, as its label names it. */
  backTo: string
  onBack: () => void
  /** Unread or waiting updates in this bot's other threads and sessions, counted on Back. */
  elsewhere?: number
  /** Opens the thread's menu from its … button; left out, the button isn't drawn. */
  onMenu?: (button: HTMLElement) => void
  /** Opens the bot's profile from its coin; left out where the header cannot. */
  onProfile?: () => void
  /** A phone's bar stands below the status bar and camera. */
  phone?: boolean
  children?: ReactNode
}) {
  // While the start's coin flies into this header, the pill hides the work button so the header
  // arriving around the named coin keeps its shape while the coin lands.
  const flying = useCoinFlying()
  const widthKey = `${title}\u0000${line ?? ""}\u0000${phone && progress ? progress.line : ""}\u0000${phone ? "phone" : "wide"}`
  const pillRef = usePillResize(widthKey)
  // A phone's title is a button when it does something: the work sheet on a code session, the
  // bot's profile on a thread, a session or a run with nothing more to open. Its own box owns the
  // pill's right end, so the press layer lights the whole title side up to the border.
  const titleButton = Boolean(phone && !flying && (progress || onProfile))
  const pill = cn(
    "pointer-events-auto flex h-12 max-w-full min-w-0 items-center gap-2 justify-self-center rounded-full bg-background/85 shadow-sm ring-1 ring-border backdrop-blur-md",
    titleButton ? "pl-1.5" : "py-1.5 pr-4 pl-1.5",
  )
  const text = (
    <div className="min-w-0">
      <h2 className="truncate text-sm leading-tight font-semibold">{title}</h2>
      {phone && progress ? (
        <p className={cn("truncate text-xs leading-tight", LINE_TONE[progress.lineTone])}>
          {(() => {
            const parts = /^(.*?)( \+\d+)$/.exec(progress.line)
            return parts ? (
              <>
                <span>{parts[1]}</span>
                <span className="font-normal text-muted-foreground">{parts[2]}</span>
              </>
            ) : (
              progress.line
            )
          })()}
        </p>
      ) : (
        line && (
          <p
            className={cn(
              "truncate text-xs leading-tight",
              lineTone === "mono"
                ? "text-muted-foreground font-mono"
                : lineTone === "muted"
                  ? "text-muted-foreground"
                  : LINE_TONE[lineTone],
            )}
          >
            {line}
          </p>
        )
      )}
    </div>
  )
  const coin = (
    <CoinButton bot={bot} onProfile={onProfile} hit="size-9 before:-inset-1">
      {progress ? (
        <ProgressRing progress={progress} bot={bot} />
      ) : (
        <CoinFace coin={bot} size={36} />
      )}
    </CoinButton>
  )
  return (
    <div data-thread-head className="relative pb-2">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -bottom-6 bg-linear-to-b from-background via-background/85 to-transparent"
      />
      <div
        className={cn(
          "relative grid grid-cols-[48px_minmax(0,1fr)_48px] items-center gap-2 px-3",
          phone ? "pt-[calc(var(--safe-top)+8px)]" : "pt-3",
        )}
      >
        <span className="relative inline-flex">
          <FloatButton aria-label={`Back to ${backTo}`} onClick={onBack} className="pointer-events-auto">
            <ArrowLeftIcon />
          </FloatButton>
          <CountBadge
            count={elsewhere}
            className="pointer-events-none absolute -top-1 -right-1"
          />
          {elsewhere > 0 && (
            <span role="status" className="sr-only">
              {`${elsewhere} new elsewhere`}
            </span>
          )}
        </span>
        {titleButton ? (
          <div ref={pillRef} data-thread-pill="" className={pill}>
            {coin}
            {progress ? (
              <PillTitleButton label={progress.label} onClick={progress.open} offset="-ml-1 pl-1">
                {text}
              </PillTitleButton>
            ) : (
              <PillTitleButton
                label={`${title}. Open ${bot.name}’s profile`}
                onClick={onProfile!}
                offset="-ml-1 pl-1"
              >
                {text}
              </PillTitleButton>
            )}
          </div>
        ) : (
          <div ref={pillRef} data-thread-pill="" className={pill}>
            {coin}
            {text}
          </div>
        )}
        {onMenu ? (
          <FloatButton
            aria-label="Thread options"
            aria-haspopup="menu"
            onClick={(e) => onMenu(e.currentTarget)}
            className="pointer-events-auto"
          >
            <EllipsisIcon />
          </FloatButton>
        ) : (
          <span aria-hidden className="size-12" />
        )}
      </div>
      {children && (
        <div className="pointer-events-auto relative mx-auto max-w-[672px] px-3 pt-2">
          {children}
        </div>
      )}
    </div>
  )
}

/**
 * The blank starts' one control: a Back button at the top left over a fade, with no title, coin or
 * menu. The start keeps no thread header, so its coin still flies into the header the first send
 * creates.
 */
export function StartBack({
  backTo,
  onBack,
  phone,
}: {
  backTo: string
  onBack: () => void
  /** A phone's button stands below the status bar and camera. */
  phone?: boolean
}) {
  return (
    <div data-start-back className="relative pb-2">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -bottom-6 bg-linear-to-b from-background via-background/85 to-transparent"
      />
      <div
        className={cn(
          "relative flex items-center px-3",
          phone ? "pt-[calc(var(--safe-top)+8px)]" : "pt-3",
        )}
      >
        <FloatButton
          aria-label={`Back to ${backTo}`}
          onClick={onBack}
          className="pointer-events-auto"
        >
          <ArrowLeftIcon />
        </FloatButton>
      </div>
    </div>
  )
}

/**
 * The main chat's header on a tablet or desktop, as a phone's floats over its chat: the bot's face
 * in the middle over a fade, opening what it opens on a phone. With `back` it is Lineup's on every
 * screen, where the chat was opened from the list of bots and Back returns there.
 */
export function FaceBar({
  back,
  phone,
  children,
}: {
  back?: { to: string; go: () => void }
  /** A phone's bar stands below the status bar and camera. */
  phone?: boolean
  children: ReactNode
}) {
  return (
    <div className="relative pb-2">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -bottom-6 bg-linear-to-b from-background via-background/85 to-transparent"
      />
      <div
        className={cn(
          "relative flex justify-center px-3",
          phone ? "pt-[calc(var(--safe-top)+8px)]" : "pt-3",
        )}
      >
        {back && (
          <FloatButton
            aria-label={`Back to ${back.to}`}
            onClick={back.go}
            className="pointer-events-auto absolute left-3 mt-1"
          >
            <ArrowLeftIcon />
          </FloatButton>
        )}
        <div className="pointer-events-auto">{children}</div>
      </div>
    </div>
  )
}

/**
 * A place's page header coin: where a start page's coin lands when its first send opens the page
 * (`morphCoin`), as a new thread's lands in `ThreadBar`. With `onProfile` it is a button that
 * opens the bot's profile with the face morph (`data-bot-face`).
 */
export function HeadCoin({
  bot,
  size = 36,
  onProfile,
}: {
  bot: Bot
  size?: number
  /** Opens the bot's profile from the coin; left out where the page header cannot. */
  onProfile?: () => void
}) {
  return (
    <CoinButton bot={bot} onProfile={onProfile} hit="before:-inset-1.5">
      <CoinFace coin={bot} size={size} />
    </CoinButton>
  )
}

/** The header's coin, marked as the face morph's source and wrapped in its profile press. */
function CoinButton({
  bot,
  onProfile,
  hit,
  children,
}: {
  bot: Bot
  onProfile?: () => void
  /** The press's outward reach, so a small coin still meets the 44 px floor. */
  hit: string
  children: ReactNode
}) {
  const face = (
    <span data-bot-face data-thread-coin className="inline-flex shrink-0">
      {children}
    </span>
  )
  if (!onProfile) return face
  return (
    <button
      type="button"
      aria-label={`${bot.name}’s profile`}
      onClick={onProfile}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full before:absolute before:content-[''] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        hit,
      )}
    >
      {face}
    </button>
  )
}
