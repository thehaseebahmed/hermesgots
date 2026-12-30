import { CheckIcon, CopyIcon, LayersIcon, PlayIcon, SquareIcon, Volume2Icon } from "lucide-react"
import { createContext, useContext, useEffect, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { copyText, useCopied } from "@/lib/copied"
import { speakBlock, stopSpeaking, useSpeaking, type Speaker } from "@/lib/host-speak"
import { sinceWords } from "@/lib/since"
import { blockWords, carriesProse } from "@/lib/speak"
import { cn } from "@/lib/utils"
import { useNow } from "./use-now"

/**
 * The bot's host that a message's read-aloud symbol speaks through, where the screen has one to
 * give: a reply drawn in a chat of a bot that can be called, and nowhere else, so a thread with no
 * host behind it offers the words to copy alone rather than a symbol that could only fail.
 */
const Voice = createContext<Speaker | undefined>(undefined)

export function VoiceProvider({ host, children }: { host?: Speaker; children: ReactNode }) {
  return <Voice.Provider value={host}>{children}</Voice.Provider>
}

/**
 * The symbols a message ends on, drawn under it: Copy takes the words as they are written, Markdown
 * included; Read it aloud speaks them in the bot's own voice, and a second press stops it; Make it a
 * thread opens a new thread quoting the whole message; and the age at the end says how long ago it
 * was written.
 *
 * A reply reads Copy, Read it aloud, Make it a thread, then its age. A failed turn's words read the
 * same row with Try again, a play symbol, in the thread symbol's place: nothing came back to quote. Your own message reads that row
 * reversed — the age first, then Read it aloud and Copy — since your bubbles stand on the other side
 * of the thread, and it has no thread symbol: a thread starts from a reply, never from your words.
 *
 * The symbols are drawn small and muted on the message's own edge, each given the 44px target a phone
 * needs through its own box rather than its mark.
 */
function Actions({
  id,
  text,
  at,
  thread,
  onThread,
  onRetry,
  now: pinned,
  side,
}: {
  id: string
  text: string
  /** When the message was written, in ms: the age at the row's end, where the row knows it. */
  at?: number
  /** A reply's own words, on the row a reply ends on: a thread starts from them. */
  thread?: string
  /** Opens a thread quoting those words. */
  onThread?: (quote: string) => void
  /** Asks a failed turn again: a play symbol where the thread symbol stands. */
  onRetry?: () => void
  /** Pins the clock the age is read against, for a test or a story. */
  now?: number
  /** Which edge the row sits on: a reply's start, or your own message's end. */
  side: "start" | "end"
}) {
  const host = useContext(Voice)
  const { copied, noteCopied } = useCopied()
  const speaking = useSpeaking(id)
  const clock = useNow(at !== undefined && pinned === undefined)
  const now = pinned ?? clock
  // A message that leaves the thread — a chat left, another one opened — takes its sound with it.
  useEffect(() => () => stopSpeaking(id), [id])
  const prose = side === "end" || carriesProse(text)
  const quote = onThread && thread?.trim() ? thread : undefined
  if (!prose && !quote && !onRetry) return null
  const target = "relative text-muted-foreground after:absolute after:-inset-1.5 after:content-['']"
  const copy = prose ? (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={target}
      aria-label={copied ? "Copied" : "Copy this text"}
      data-sound="none"
      onClick={() => void copyText(side === "end" ? text : blockWords(text), noteCopied)}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </Button>
  ) : null
  const speak =
    prose && host ? (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={target}
        aria-label={speaking === "playing" ? "Stop speaking" : "Read it aloud"}
        aria-pressed={Boolean(speaking)}
        onClick={() => void speakBlock(id, host, text)}
      >
        {speaking === "waiting" ? (
          <Spinner />
        ) : speaking === "playing" ? (
          <SquareIcon className="fill-current" />
        ) : (
          <Volume2Icon />
        )}
      </Button>
    ) : null
  const retry = onRetry ? (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={target}
      aria-label="Try again"
      onClick={onRetry}
    >
      <PlayIcon />
    </Button>
  ) : null
  const makeThread = quote ? (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={target}
      aria-label="Make it a thread"
      onClick={() => onThread?.(quote)}
    >
      <LayersIcon />
    </Button>
  ) : null
  const age =
    at === undefined ? null : (
      <time
        dateTime={new Date(at).toISOString()}
        className="text-xs whitespace-nowrap text-muted-foreground"
      >
        {sinceWords(at, now)}
      </time>
    )
  return (
    <div
      data-slot={side === "end" ? "my-actions" : "reply-actions"}
      className={cn(
        "flex items-center gap-1",
        side === "end" ? "mr-0.5 self-end" : "ml-0.5 self-start",
      )}
    >
      {side === "end" ? (
        <>
          {age}
          {speak}
          {copy}
        </>
      ) : (
        <>
          {copy}
          {speak}
          {retry ?? makeThread}
          {age}
        </>
      )}
    </div>
  )
}

/**
 * A reply's block ends on its symbols: Copy and Read it aloud, and — on the block the reply ends on,
 * where the message's own words are given — Make it a thread and how long ago it was written.
 */
export function BlockActions({
  id,
  text,
  at,
  thread,
  onThread,
}: {
  id: string
  text: string
  /** When the host wrote this block, in ms. */
  at?: number
  /** The message's words in full, given only to the block the reply ends on. */
  thread?: string
  onThread?: (quote: string) => void
}) {
  return (
    <Actions id={id} text={text} at={at} thread={thread} onThread={onThread} side="start" />
  )
}

/**
 * A failed turn's words end on a reply's row: Copy, Read it aloud, Try again where Make it a thread
 * would be, and when the host gave up. Try again is left out while it can't be pressed.
 */
export function FailedActions({
  id,
  text,
  at,
  onRetry,
  now,
}: {
  id: string
  text: string
  at?: number
  onRetry?: () => void
  now?: number
}) {
  return <Actions id={id} text={text} at={at} onRetry={onRetry} now={now} side="start" />
}

/** Your own message ends on the same row reversed: its age, Read it aloud and Copy. */
export function MyActions({ id, text, at }: { id: string; text: string; at?: number }) {
  return <Actions id={id} text={text} at={at} side="end" />
}
