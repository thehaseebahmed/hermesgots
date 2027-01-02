/**
 * The pieces a chat log is made of in the redesign. Familiar: the bot's words, your bubbles
 * with their queued and failed states, the work block with its steps (`work-row.tsx`), the
 * sub-agent card. What is new is their shape: your bubbles cap at 290 px on a phone (two thirds of the column wider) with 22 px corners, and the work block
 * is a hairline so it reads quieter than the answer.
 */
import {
  ArrowDownIcon,
  CalendarClockIcon,
  CheckIcon,
  ChevronRightIcon,
  FileIcon,
  LayersIcon,
  PlayIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { memo, useId } from "react"

import type { Step } from "@/chat-next/rows"
import { Button } from "@/components/ui/button"
import { equal } from "@/lib/equal"
import type { PickNames } from "@/lib/remark-picks"
import { mediaImages } from "@/lib/media-parts"
import type { HostConnection } from "@/lib/plugin-info"
import { failureWords } from "@/lib/turn-failure"
import { cn } from "@/lib/utils"
import { BlockActions, FailedActions, MyActions } from "./block-actions"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { FloatButton } from "./float-button"
import { Markdown, ReplyEnd } from "./markdown"
import { MediaTag } from "./media-tag"
import { useDevice } from "./responsive"
import { Orb, type OrbLook } from "./ui/thinking-orbs"
import { useNow } from "./use-now"

/** The quiet break below, with its label between two hairlines. */
function SeparatorLine({ label, news, slot }: { label: string; news?: boolean; slot?: string }) {
  return (
    <div
      role="separator"
      aria-label={label}
      {...(slot ? { "data-slot": slot } : {})}
      className={cn(
        "flex items-center gap-3 py-2 text-xs font-medium",
        news ? "text-info" : "text-muted-foreground",
      )}
    >
      <span className={cn("h-px flex-1", news ? "bg-info/30" : "bg-border")} />
      {label}
      <span className={cn("h-px flex-1", news ? "bg-info/30" : "bg-border")} />
    </div>
  )
}

/** Where the day changes, and where the news since you last looked starts. */
export const DayLine = memo(function DayLine({ label, news }: { label: string; news?: boolean }) {
  return <SeparatorLine label={label} news={news} />
})

/** Where the host compacted the conversation; the rows above are summarised in what follows. */
export const CompactionLine = memo(function CompactionLine() {
  return <SeparatorLine label="Compaction" slot="compaction" />
})

/** Where the bot moved to its fallback's account, or back to its own. */
export const AccountLine = memo(function AccountLine({ label }: { label: string }) {
  return <SeparatorLine label={label} slot="account" />
})

export type SendState = "sent" | "queued" | "failed" | "steer"

/** The same mark and 44 px press a message's other symbol buttons wear, so the row stays one shape. */
const ACTION = "relative text-muted-foreground after:absolute after:-inset-1.5 after:content-['']"

/** Your message. Queued ones wait outlined with a play symbol for Send now and a trash symbol for Remove; failed ones keep a play symbol for Try again and a trash symbol for Remove. */
export const MyBubble = memo(function MyBubble({
  text,
  state = "sent",
  botName,
  onAgain,
  onRemove,
  files,
  onOpenFile,
  opens,
  waiting = false,
  at,
  picks,
  todo,
}: {
  text: string
  /** The `/skill` and `@reference` names to accent in the words, as the composer did. */
  picks?: PickNames
  state?: SendState
  botName: string
  /** The names of the files the message carried. */
  files?: string[]
  /** Opens one of them in the Previewer, by its place in `files`; a file it can't open is a label. */
  onOpenFile?: (at: number) => void
  /** Which files open, where only some can; with none given, every file does. */
  opens?: boolean[]
  /** Try again on a failed one, Send now on a queued one. */
  onAgain?: () => void
  onRemove?: () => void
  /** Try again or Send now can't be pressed yet, while the bot is still at work. */
  waiting?: boolean
  /** What to do before a failed one can go, such as updating the host. */
  todo?: string
  /** When you sent it, in ms: the age a sent message carries under its bubble. */
  at?: number
}) {
  const queued = state === "queued"
  const failed = state === "failed"
  const blockId = useId()
  // A phone caps a bubble at 290 px; a wider screen lets it run to two thirds of the column.
  const cap = useDevice() === "phone" ? "max-w-[290px]" : "max-w-[448px]"
  return (
    <div className="flex flex-col items-end gap-1">
      {files?.map((name, at) => {
        const chip = (
          <>
            <FileIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">{name}</span>
          </>
        )
        const look = cn(
          "inline-flex items-center gap-1.5 rounded-2xl bg-muted px-3 py-2 text-sm font-medium",
          cap,
        )
        return onOpenFile && opens?.[at] !== false ? (
          <button
            key={`${name}-${at}`}
            type="button"
            aria-label={`Open ${name}`}
            onClick={() => onOpenFile(at)}
            className={cn(look, "min-h-11 text-left hover:bg-accent")}
          >
            {chip}
          </button>
        ) : (
          <span key={`${name}-${at}`} className={look}>
            {chip}
          </span>
        )
      })}
      {text && (
        <div
          data-slot="my-bubble"
          className={cn(
            cap,
            "rounded-[22px] px-4 py-2.5 text-base break-words",
            queued ? "bg-background ring-[1.5px] ring-border ring-inset" : "bg-(--hub-soft)",
            failed && "ring-[1.5px] ring-destructive/50 ring-inset",
            queued && "opacity-85",
          )}
        >
          <Markdown text={text} tone="bubble" picks={picks} />
        </div>
      )}
      {!queued && !failed && text && at !== undefined && (
        <MyActions id={`${blockId}-me`} text={text} at={at} />
      )}
      {(queued || failed) && (
        <div className="mr-0.5 flex items-center gap-1 text-xs">
          <span className={failed ? "font-medium text-destructive-ink" : "text-muted-foreground"}>
            {failed ? "Not sent" : `Next up, after ${botName} finishes`}
          </span>
          {onAgain && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className={ACTION}
              aria-label={failed ? "Try again" : "Send now"}
              disabled={waiting}
              onClick={onAgain}
            >
              <PlayIcon />
            </Button>
          )}
          {onRemove && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className={ACTION}
              aria-label="Remove"
              onClick={onRemove}
            >
              <Trash2Icon />
            </Button>
          )}
        </div>
      )}
      {failed && todo && (
        <p className={cn(cap, "mr-0.5 text-right text-xs text-muted-foreground")}>{todo}</p>
      )}
    </div>
  )
}, (a, b) =>
  a.text === b.text &&
  a.todo === b.todo &&
  a.state === b.state &&
  a.botName === b.botName &&
  a.at === b.at &&
  a.waiting === b.waiting &&
  Boolean(a.onOpenFile) === Boolean(b.onOpenFile) &&
  Boolean(a.onAgain) === Boolean(b.onAgain) &&
  Boolean(a.onRemove) === Boolean(b.onRemove) &&
  (a.files === b.files || equal(a.files, b.files)) &&
  (a.opens === b.opens || equal(a.opens, b.opens)) &&
  // Compared by value: the thread builds the names afresh on every draw, and skills read after the
  // bubble mounted must still reach it.
  equal(a.picks?.skills, b.picks?.skills) &&
  equal(a.picks?.mentions, b.picks?.mentions),
)

/** The bot's words, full width. A super agent's members sign theirs with a 20 px face. */
export const BotText = memo(function BotText({
  text,
  by,
  caret,
  stopped,
  host,
  onOpenMedia,
  at,
  thread,
  onThread,
}: {
  text: string
  by?: Bot
  caret?: boolean
  stopped?: boolean
  /** The bot's host, which signs the files the reply names. */
  host?: HostConnection
  /** Opens one of those files in the Previewer. */
  onOpenMedia?: (path: string) => void
  /** When the host wrote this block, in ms. */
  at?: number
  /** The message's words in full, given only to the row the reply ends on. */
  thread?: string
  /** Opens a thread quoting them. */
  onThread?: (quote: string) => void
}) {
  const parts = mediaImages(text)
  const blockId = useId()
  // The row the reply ends on: the last of its words, which is where a thread and an age are drawn,
  // even where the message ends on a file rather than on words.
  const lastText = parts.findLastIndex((part) => part.kind === "text")
  const last = parts.length - 1
  const end = caret ? "caret" : stopped ? "stopped" : undefined
  const endsInMedia = parts.at(-1)?.kind === "media"
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-lg outline-none select-text focus-visible:ring-2 focus-visible:ring-ring",
        !parts.some((part) => part.kind === "media") && "gap-1",
      )}
    >
      {by && (
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <CoinFace coin={by} size={20} /> {by.name}
        </span>
      )}
      {parts.map((part, index) =>
        part.kind === "text" ? (
          <div key={`${part.at}-text`} className="flex flex-col gap-1">
            <Markdown
              text={part.text}
              end={index === last ? end : undefined}
              className={cn("text-base leading-relaxed", stopped && "text-muted-foreground")}
            />
            {caret ? null : (
              <BlockActions
                id={`${blockId}-${part.at}`}
                text={part.text}
                at={index === lastText ? at : undefined}
                thread={index === lastText ? thread : undefined}
                onThread={onThread}
              />
            )}
          </div>
        ) : (
          <MediaTag key={`${part.at}-media`} paths={part.paths} host={host} onOpen={onOpenMedia} />
        ),
      )}
      {endsInMedia && end && <ReplyEnd end={end} />}
      {!caret && lastText < 0 && (
        <BlockActions
          id={`${blockId}-end`}
          text=""
          at={at}
          thread={thread}
          onThread={onThread}
        />
      )}
    </div>
  )
})

export type { Step }

export interface RoutineLineData {
  /** The routine's name. The line is drawn only when a name is known. */
  name: string
  /** When the routine ran, already written in the reader's words: `7:00`, `Mon 7:00`, `3 Dec, 7:00`. */
  when?: string
  /** The run the line opens, where the ledger names it. */
  runId?: string
  /** The routine the line opens when no run is named. */
  jobId?: string
  /** Opens the run, else the routine's own page. */
  onOpen?: () => void
  /** Drawn pressed for the state sheet; the live button takes the tint from the browser. */
  pressed?: boolean
  /** Drawn focused for the state sheet; the live button takes the ring from the keyboard. */
  focused?: boolean
}

/**
 * One routine's line above its answer: the routine's icon and name, when it ran, and an arrow that
 * opens the run. It keeps the 44px hit height with a pseudo-element around the 32px pill, so the
 * line stays tight to the words below it. With neither a run nor a routine to open, it is plain
 * text with no arrow.
 */
export function RoutineLine({
  name,
  when,
  runId,
  jobId,
  onOpen,
  pressed,
  focused,
}: RoutineLineData) {
  const hasTarget = Boolean(runId || jobId)
  const label = `${name}, routine run${when ? ` at ${when}` : ""}. ${runId ? "Open run" : "Open routine"}`
  const pill = cn(
    "relative -ml-[10px] inline-flex h-8 max-w-full items-center gap-1.5 rounded-full pr-3 pl-[10px] whitespace-nowrap text-routine-ink",
    hasTarget &&
      "outline-none select-none focus-visible:ring-2 focus-visible:ring-routine-ink active:bg-routine-soft",
    pressed && "bg-routine-soft",
    focused && "ring-2 ring-routine-ink",
  )
  const body = (
    <>
      <CalendarClockIcon className="size-[15px] shrink-0" aria-hidden />
      <span className="min-w-0 truncate text-[13px] leading-none font-semibold">{name}</span>
      {when && (
        <span className="shrink-0 text-[13px] leading-none font-medium text-muted-foreground">
          · {when}
        </span>
      )}
      {hasTarget && (
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      )}
    </>
  )
  if (!hasTarget) {
    return (
      <span data-slot="routine-line" className={pill}>
        {body}
      </span>
    )
  }
  return (
    <button
      type="button"
      data-slot="routine-line"
      aria-label={label}
      onClick={onOpen}
      className={cn(
        pill,
        "cursor-pointer after:absolute after:inset-x-0 after:-top-1.5 after:-bottom-1.5",
      )}
    >
      {body}
    </button>
  )
}

/** The bot's words in a routine's answer: its line above them, the words alone for hold and copy. */
export const RoutineMessage = memo(function RoutineMessage({
  text,
  routine,
  by,
  caret,
  stopped,
  host,
  onOpenMedia,
  at,
  thread,
  onThread,
}: {
  text: string
  routine?: RoutineLineData
  by?: Bot
  caret?: boolean
  stopped?: boolean
  host?: HostConnection
  onOpenMedia?: (path: string) => void
  /** When the host wrote the routine's words, in ms. */
  at?: number
  /** The message's words in full, given only to the row the reply ends on. */
  thread?: string
  onThread?: (quote: string) => void
}) {
  return (
    <div className="flex w-full flex-col items-start gap-[2px]">
      {routine?.name && <RoutineLine {...routine} />}
      <BotText
        text={text}
        by={by}
        caret={caret}
        stopped={stopped}
        host={host}
        onOpenMedia={onOpenMedia}
        at={at}
        thread={thread}
        onThread={onThread}
      />
    </div>
  )
}, (a, b) =>
  a.text === b.text &&
  a.by === b.by &&
  a.caret === b.caret &&
  a.stopped === b.stopped &&
  a.at === b.at &&
  a.thread === b.thread &&
  a.onThread === b.onThread &&
  a.host === b.host &&
  a.onOpenMedia === b.onOpenMedia &&
  a.routine?.name === b.routine?.name &&
  a.routine?.when === b.routine?.when &&
  a.routine?.runId === b.routine?.runId &&
  a.routine?.jobId === b.routine?.jobId &&
  a.routine?.pressed === b.routine?.pressed &&
  a.routine?.focused === b.routine?.focused &&
  Boolean(a.routine?.onOpen) === Boolean(b.routine?.onOpen),
)

export { WorkRow } from "./work-row"

/** A sub-agent's own work, or a thread made from a message: a card that opens it. */
export const ThreadCard = memo(function ThreadCard({
  title,
  sub,
  onOpen,
}: {
  title: string
  sub: string
  /** Opens what it did; left out until the host has listed it. */
  onOpen?: () => void
}) {
  return (
    <button
      type="button"
      disabled={!onOpen}
      onClick={onOpen}
      className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-muted/60 px-3 text-left enabled:hover:bg-accent"
    >
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-(--hub-soft) text-(--hub-fg)">
        <LayersIcon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
      </span>
      <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
    </button>
  )
})

/** Another bot asked for a one-off answer (agent_ask): its face, what was asked, and that it answered. */
export function HandoffCard({ bot, title, sub }: { bot: Bot; title: string; sub: string }) {
  return (
    <div className="flex min-h-14 items-center gap-3 rounded-2xl px-3 ring-1 ring-border">
      <CoinFace coin={bot} size={32} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
      </span>
    </div>
  )
}

/** The line in the log that points down at a docked card. */
export function WaitLine({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-sm font-medium text-info">
      <ArrowDownIcon className="size-4" aria-hidden /> {text}
    </p>
  )
}

/** Scrolled away from a chat's end, a round button floats over it and returns to the newest message. */
export function ScrollToEnd({ onClick }: { onClick?: () => void }) {
  return (
    <div className="pointer-events-none sticky bottom-0 z-10 flex shrink-0 justify-center">
      <FloatButton
        aria-label="Scroll to end"
        data-slot="scroll-to-end"
        size={24}
        className="pointer-events-auto relative bg-background after:absolute after:-inset-2.5 [&_svg]:size-3"
        onClick={onClick}
      >
        <ArrowDownIcon aria-hidden />
      </FloatButton>
    </div>
  )
}

/** The quiet record of what you answered. */
export const AnswerLine = memo(function AnswerLine({
  text,
  deny,
}: {
  text: string
  deny?: boolean
}) {
  return (
    <p
      className={cn(
        "inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-xs font-medium",
        deny ? "bg-muted text-muted-foreground" : "bg-(--hub-soft) text-(--hub-fg)",
      )}
    >
      {deny ? (
        <XIcon className="size-3.5" aria-hidden />
      ) : (
        <CheckIcon className="size-3.5" aria-hidden />
      )}{" "}
      {text}
    </p>
  )
})

/**
 * The host gave up on a turn: its words, or a known failure class's short reason and hint with the
 * raw words underneath, over a reply's own row of symbols with Try again, a play symbol, in its
 * thread symbol's place. `now` pins the clock for a test or a story.
 */
export function Failed({
  id = "failed",
  text,
  failureClass,
  retryable,
  resetsAt,
  attempts,
  at,
  onRetry,
  now,
}: {
  /** The row's id, which its Read it aloud speaks under. */
  id?: string
  text: string
  failureClass?: string
  retryable?: boolean
  resetsAt?: number
  attempts?: number
  /** When the host gave up, in ms: the age the row ends on. */
  at?: number
  onRetry?: () => void
  now?: number
}) {
  const clock = useNow(now === undefined)
  const words = failureWords(
    {
      text,
      ...(failureClass !== undefined ? { failureClass } : {}),
      ...(retryable !== undefined ? { retryable } : {}),
      ...(resetsAt !== undefined ? { resetsAt } : {}),
      ...(attempts !== undefined ? { attempts } : {}),
    },
    now ?? clock,
  )
  return (
    <div className="flex flex-col items-start gap-1">
      <p className="text-sm break-words text-destructive-ink">{words.line}</p>
      {words.detail && (
        <p className="text-xs break-words text-muted-foreground">{words.detail}</p>
      )}
      <FailedActions
        id={id}
        text={words.detail ? `${words.line}\n\n${words.detail}` : words.line}
        at={at}
        onRetry={onRetry}
        now={now}
      />
    </div>
  )
}

/** Under your message while the bot thinks: its orb and one of the app's rotating words. */
export function StatusLine({ look, word }: { look: OrbLook; word: string }) {
  const named = look.state
    ? look.variant && look.variant !== "default"
      ? `${look.state}-${look.variant}`
      : look.state
    : "base"
  return (
    <p
      role="status"
      data-look={named}
      className="flex items-center gap-2 text-sm font-medium text-(--hub-fg)"
    >
      <Orb {...look} size={20} className="shrink-0" /> {word}
    </p>
  )
}
