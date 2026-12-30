/** Shared live/Storybook call surface (Calls). The host owns the conversation and jobs. */
import {
  AudioLinesIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CodeXmlIcon,
  Maximize2Icon,
  MessageCircleIcon,
  MicIcon,
  MicOffIcon,
  Minimize2Icon,
  PhoneOffIcon,
  SearchIcon,
  Volume2Icon,
  XIcon,
} from "lucide-react"
import { useState, useSyncExternalStore, type ReactNode } from "react"
import { useWide } from "@/lib/media"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { BotCoin, type CoinState } from "./bot-coin"
import { HUB_CLASS, hubStyle } from "./coin"
import { CoinFace } from "./coin-face"
import { Button } from "./ui/button"

import {
  activeWork,
  waitingWork,
  statusText,
  type TalkSignal,
  type TalkJob,
  type TalkView,
  type TalkLine,
  type TalkRoute,
  type TalkMeter,
} from "@/lib/continuous-talk-types"
export type {
  TalkSignal,
  TalkJob,
  TalkView,
  TalkLine,
  TalkRoute,
} from "@/lib/continuous-talk-types"
export interface TalkSurfaceProps {
  bot: Bot
  signal: TalkSignal
  elapsed: string
  compact: boolean
  onCompact: (compact: boolean) => void
  onMute: () => void
  onEnd: () => void
  onRetry: () => void
  onClose: () => void
  onWork: (job: TalkJob) => void
  /** Stops the bot mid-sentence, where the call's own playback can be stopped. */
  onInterrupt?: () => void
  /** Where a phone plays the call; absent where there is nothing to choose. */
  route?: TalkRoute
  onRoute?: (route: TalkRoute) => void
  jobs: TalkJob[]
  lines: TalkLine[]
  caption?: string
  captionWho?: TalkLine["who"]
  detail?: string
  initialView?: TalkView
  levels?: number[]
  meter?: TalkMeter
  /** The local rehearsal observes the real controls; normal calls do not render guide anchors. */
  onPracticeView?: (view: TalkView) => void
}

const HEIGHTS = [
  12, 15, 25, 16, 29, 42, 24, 18, 37, 49, 35, 18, 42, 61, 43, 26, 54, 72, 50, 23, 45, 59, 39, 20,
  33, 48, 29, 16, 26, 38, 21, 14, 19, 12, 9,
]
const STATUS: Record<TalkSignal, string> = {
  connecting: "Connecting…",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  muted: "Microphone muted",
  reconnecting: "Reconnecting…",
  ended: "Call ended",
  error: "Call interrupted",
}
const LABEL: Record<TalkJob["kind"], string> = { code: "Code", chat: "Chat", research: "Research" }
const FACE: Partial<Record<TalkSignal, CoinState>> = {
  listening: "listening",
  thinking: "thinking",
  speaking: "writing",
  reconnecting: "offline",
}
export function ContinuousTalkSurface({
  bot,
  signal,
  elapsed,
  compact,
  onCompact,
  onMute,
  onEnd,
  onRetry,
  onClose,
  onWork,
  onInterrupt,
  route,
  onRoute,
  jobs,
  lines,
  caption,
  captionWho,
  detail,
  initialView = "call",
  levels,
  meter,
  onPracticeView,
}: TalkSurfaceProps) {
  const full = !useWide()
  const [view, setShownView] = useState<TalkView>(initialView)
  const setView = (next: TalkView) => {
    setShownView(next)
    onPracticeView?.(next)
  }
  const anchor = (name: string) => (onPracticeView ? `talk-guide-${name}` : undefined)
  const live = signal !== "ended" && signal !== "error"
  const waiting = jobs.find((job) => waitingWork(job.status))
  const active = jobs.filter((job) => activeWork(job.status)).length
  const working = `${active} session${active === 1 ? "" : "s"} working`
  const open = (job: TalkJob) => {
    onCompact(true)
    setView("call")
    onWork(job)
  }

  if (compact && live)
    return (
      <div
        aria-label="Call minimized"
        data-setup-anchor={anchor("panel")}
        data-talk-compact
        className="pointer-events-auto absolute right-3 bottom-[calc(164px+var(--safe-bottom,0px))] z-50 flex h-[60px] max-w-[calc(100%-24px)] items-center gap-1 rounded-full border border-border bg-popover p-1.5 shadow-xl lg:right-5 lg:bottom-[160px]"
      >
        <button
          type="button"
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full px-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-setup-anchor={anchor("expand")}
          aria-label="Expand call"
          onClick={() => onCompact(false)}
        >
          <CoinFace coin={bot} size={36} cue={false} />
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold">
              {bot.name} <span className="ml-1 font-normal text-muted-foreground">{elapsed}</span>
            </span>
            <span
              className={cn(
                "block truncate text-xs",
                signal === "muted" || signal === "reconnecting"
                  ? "text-muted-foreground"
                  : "text-success-ink",
              )}
            >
              {onPracticeView ? `Practice · ${STATUS[signal]}` : STATUS[signal]}
            </span>
          </span>
          <Maximize2Icon className="ml-1 size-4 shrink-0 text-muted-foreground" />
        </button>
        <MuteButton signal={signal} onMute={onMute} />
        <CallButton end label="End call" onClick={onEnd}>
          <PhoneOffIcon />
        </CallButton>
      </div>
    )
  return (
    <section
      aria-label="Call"
      data-setup-anchor={anchor("panel")}
      data-talk-panel={full ? "fullscreen" : "medium"}
      style={hubStyle(bot.face.hue)}
      className={cn(
        HUB_CLASS,
        "pointer-events-auto absolute z-50 flex min-h-0 flex-col overflow-hidden bg-popover text-foreground",
        full
          ? "inset-0"
          : "right-3 bottom-[132px] max-h-[calc(100%-152px)] w-[352px] max-w-[calc(100%-24px)] rounded-[28px] border border-border shadow-2xl lg:right-5 lg:bottom-[160px] lg:max-h-[calc(100%-180px)]",
      )}
    >
      <div
        className={cn(
          "flex shrink-0 items-center gap-3 px-4 pt-3 pb-2",
          full && "pt-[max(16px,env(safe-area-inset-top))]",
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] font-semibold">{bot.name}</div>
          <div className="font-mono text-xs text-muted-foreground tabular-nums">
            {onPracticeView && "Practice · "}
            {elapsed}
          </div>
        </div>
        {live ? (
          <Button
            variant="ghost"
            size="icon-lg"
            className="size-11"
            aria-label="Minimize call"
            onClick={() => onCompact(true)}
          >
            {full ? <ChevronDownIcon className="size-5" /> : <Minimize2Icon className="size-5" />}
          </Button>
        ) : (
          <Button variant="ghost" className="size-11" aria-label="Back to app" onClick={onClose}>
            <XIcon />
          </Button>
        )}
      </div>
      {live ? (
        <>
          <div
            className={cn(
              "flex min-h-0 flex-1 flex-col items-center overflow-y-auto overscroll-contain px-4",
              full && view === "call" ? "justify-center" : "pt-1",
            )}
            data-talk-content
          >
            <div
              className={cn(
                "mx-auto flex w-full max-w-[420px] shrink-0 flex-col items-center",
                full && view === "call" ? "grow justify-center py-4" : "py-2",
              )}
            >
              {view === "call" ? (
                <>
                  <TalkFace
                    bot={bot}
                    signal={signal}
                    large={full}
                    levels={levels}
                    meter={meter}
                    onInterrupt={signal === "speaking" ? onInterrupt : undefined}
                  />
                  <div
                    data-setup-anchor={anchor("status")}
                    role="status"
                    className={cn("mt-4 text-center font-semibold", full ? "text-2xl" : "text-lg")}
                  >
                    {STATUS[signal]}
                  </div>
                  {detail && (
                    <p className="mt-1 text-center text-sm text-muted-foreground">{detail}</p>
                  )}
                  <p
                    data-talk-caption
                    className={cn(
                      "mt-3 line-clamp-3 w-full px-1 text-center text-[15px] leading-relaxed",
                      full ? "min-h-[4.5rem]" : "min-h-0",
                      captionWho === "You" ? "text-muted-foreground" : "text-foreground",
                    )}
                  >
                    {caption}
                  </p>
                </>
              ) : (
                <div className="w-full">
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-[17px] font-semibold">
                      {view === "transcript" ? "Transcript" : "Background work"}
                    </h2>
                    <Button
                      variant="ghost"
                      className="size-11"
                      data-setup-anchor={anchor("back")}
                      aria-label="Back to call"
                      onClick={() => setView("call")}
                    >
                      <XIcon />
                    </Button>
                  </div>
                  {view === "transcript" ? (
                    <ol
                      className={cn(
                        "space-y-3 pb-2",
                        !full && "max-h-[min(48dvh,350px)] overflow-y-auto",
                      )}
                    >
                      {lines.map((line, i) => (
                        <li
                          key={i}
                          className={cn(
                            "rounded-2xl px-3 py-2.5",
                            line.who === "You" ? "ml-8 bg-muted" : "mr-6 bg-accent/70",
                          )}
                        >
                          <div className="mb-0.5 text-xs font-medium text-muted-foreground">
                            {line.who === "You" ? "You" : bot.name}
                          </div>
                          <p className="text-sm leading-relaxed whitespace-pre-wrap">{line.text}</p>
                        </li>
                      ))}
                      {!lines.length && (
                        <li className="py-6 text-center text-sm text-muted-foreground">
                          Your conversation will appear here.
                        </li>
                      )}
                    </ol>
                  ) : (
                    <div className="space-y-1" data-setup-anchor={anchor("jobs")}>
                      {jobs.map((job) => (
                        <WorkRow key={job.id} job={job} onClick={() => open(job)} />
                      ))}
                      {!jobs.length && (
                        <p className="py-6 text-center text-sm text-muted-foreground">
                          No background work yet.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            {view === "call" && jobs.length > 0 && (
              <div className="mx-auto mb-2 w-full max-w-[420px] shrink-0">
                {waiting ? (
                  <WorkRow job={waiting} attention onClick={() => open(waiting)} />
                ) : (
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-2xl border border-border/70 bg-muted/40 p-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    data-setup-anchor={anchor("work")}
                    onClick={() => setView("activity")}
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-background">
                      <CodeXmlIcon className="size-4 text-muted-foreground" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">
                        {active ? working : "Background work"}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {jobs.map((job) => job.title).join(" · ")}
                      </span>
                    </span>
                    <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                )}
              </div>
            )}
          </div>
          <div
            className={cn(
              "mx-auto flex w-full max-w-[420px] shrink-0 items-start justify-center gap-4 px-4 pt-3 pb-4",
              full && "pb-[max(24px,env(safe-area-inset-bottom))]",
            )}
          >
            {route && onRoute && (
              <Control label="Speaker">
                <CallButton
                  label="Speaker"
                  pressed={route === "speaker"}
                  disabled={signal === "connecting"}
                  onClick={() => onRoute(route === "speaker" ? "earpiece" : "speaker")}
                >
                  <Volume2Icon />
                </CallButton>
              </Control>
            )}
            <Control anchor={anchor("mute")} label={signal === "muted" ? "Unmute" : "Mute"}>
              <MuteButton signal={signal} onMute={onMute} />
            </Control>
            <Control anchor={anchor("transcript")} label="Transcript">
              <CallButton
                label="Show transcript"
                pressed={view === "transcript"}
                onClick={() => setView(view === "transcript" ? "call" : "transcript")}
              >
                <MessageCircleIcon />
              </CallButton>
            </Control>
            <Control anchor={anchor("end")} label="End">
              <CallButton end label="End call" onClick={onEnd}>
                <PhoneOffIcon />
              </CallButton>
            </Control>
          </div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-6 text-center">
          <span className="mb-4 flex size-16 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <PhoneOffIcon className="size-7" />
          </span>
          <h2 className="text-xl font-semibold">{STATUS[signal]}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {detail ??
              (active ? `${active} session${active === 1 ? " is" : "s are"} still working.` : "")}
          </p>
          <div className="mt-6 flex w-full max-w-64 flex-col items-stretch gap-2">
            <Button className="h-11" onClick={onRetry}>
              <AudioLinesIcon aria-hidden /> Call again
            </Button>
            <Button variant="ghost" className="h-11" onClick={onClose}>
              Back to app
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

const emptySubscribe = () => () => {}
/** The bot is who you talk to, so its face is the call: its coin wears the state, and the wave
 * under it moves with whoever is speaking, in the bot's colour when it is the bot. */
function TalkFace({
  bot,
  signal,
  large,
  levels,
  meter,
  onInterrupt,
}: {
  bot: Bot
  signal: TalkSignal
  large: boolean
  levels?: number[]
  meter?: TalkMeter
  onInterrupt?: () => void
}) {
  const face = (
    <BotCoin
      face={bot.face}
      label={bot.name}
      size={large ? 152 : 96}
      state={signal === "muted" ? "ready" : (FACE[signal] ?? "ready")}
      cue={false}
    />
  )
  return (
    <div className="flex shrink-0 flex-col items-center gap-4">
      {onInterrupt ? (
        <button
          type="button"
          aria-label={`Stop ${bot.name}`}
          onClick={onInterrupt}
          className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {face}
        </button>
      ) : (
        <span aria-hidden>{face}</span>
      )}
      <VoiceSignal signal={signal} large={large} levels={levels} meter={meter} />
    </div>
  )
}
/** Only this subtree hears the meter, so a level tick redraws the bars and nothing else. */
function VoiceSignal({
  signal,
  large,
  levels: fixtureLevels,
  meter,
}: {
  signal: TalkSignal
  large: boolean
  levels?: number[]
  meter?: TalkMeter
}) {
  const levels = useSyncExternalStore(
    meter?.subscribe ?? emptySubscribe,
    meter?.get ?? (() => fixtureLevels),
  )
  const active = signal === "listening" || signal === "speaking"
  const bars = large ? 28 : 20
  return (
    <div
      aria-hidden
      className={cn("flex h-10 items-center justify-center gap-1", large ? "w-56" : "w-40")}
    >
      {signal === "muted" ? (
        <MicOffIcon className="size-5 text-muted-foreground" />
      ) : (
        Array.from({ length: bars }, (_, i) => {
          const level = levels?.[levels.length - bars + i]
          const height = !active
            ? 12
            : level !== undefined
              ? 12 + Math.max(0, Math.min(1, level)) * 88
              : signal === "speaking"
                ? HEIGHTS[i % HEIGHTS.length]
                : Math.max(12, HEIGHTS[i % HEIGHTS.length] * 0.7)
          return (
            <span
              key={i}
              className={cn(
                "w-1 shrink-0 rounded-full",
                signal === "speaking"
                  ? "bg-(--hub)"
                  : active
                    ? "bg-foreground/60"
                    : "bg-foreground/20",
                active && level === undefined && "motion-safe:animate-pulse",
              )}
              style={{
                height: `${height}%`,
                animationDelay: `${i * 43}ms`,
                animationDuration: `${700 + (i % 5) * 160}ms`,
              }}
            />
          )
        })
      )}
    </div>
  )
}
function MuteButton({ signal, onMute }: { signal: TalkSignal; onMute: () => void }) {
  return (
    <CallButton
      label={signal === "muted" ? "Unmute microphone" : "Mute microphone"}
      pressed={signal === "muted"}
      onClick={onMute}
      disabled={signal === "connecting" || signal === "reconnecting"}
    >
      {signal === "muted" ? <MicOffIcon /> : <MicIcon />}
    </CallButton>
  )
}
function CallButton({
  label,
  pressed,
  disabled,
  end,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  end?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant={end ? "destructive" : "secondary"}
      size="icon-lg"
      className={cn(
        "size-12 rounded-full [&_svg]:size-5",
        pressed && "bg-foreground text-background hover:bg-foreground/90 hover:text-background",
      )}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
function Control({
  label,
  anchor,
  children,
}: {
  label: string
  anchor?: string
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
      <span data-setup-anchor={anchor}>{children}</span>
      <span className="text-xs whitespace-nowrap text-muted-foreground">{label}</span>
    </div>
  )
}
function WorkRow({
  job,
  attention,
  onClick,
}: {
  job: TalkJob
  attention?: boolean
  onClick: () => void
}) {
  const Icon =
    job.kind === "code" ? CodeXmlIcon : job.kind === "research" ? SearchIcon : MessageCircleIcon
  return (
    <button
      type="button"
      className={cn(
        "flex min-h-[60px] w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        attention ? "bg-info/10" : "bg-muted/60",
      )}
      onClick={onClick}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-background">
        <Icon className="size-5 text-muted-foreground" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {attention ? `${job.title} needs you` : job.title}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {attention
            ? `Open in ${LABEL[job.kind]}`
            : `${LABEL[job.kind]} · ${job.detail || statusText(job.status)}`}
        </span>
      </span>
      {!attention && (
        <span className="shrink-0 text-xs text-muted-foreground">{statusText(job.status)}</span>
      )}
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}
