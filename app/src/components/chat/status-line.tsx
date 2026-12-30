import type { ReactNode } from "react"

import { useCodeFace } from "@/components/chat/code-face"
import { SubagentCount } from "@/components/chat/subagent-count"
import { WORK_ROW_CLASS, WorkSign } from "@/components/chat/work-row"
import { kindOf, PLAIN_STATE, type BusyKind } from "@/lib/busy-words"
import type { FootLine } from "@/lib/thinking"
import { REPLY_EDGE } from "@/lib/layout"
import { useBusyWord } from "@/lib/use-busy-word"
import { cn } from "@/lib/utils"

/**
 * What a reply is doing, in one line under it: the chat's own activity line, and the line a
 * question the agent asked waits on while this screen holds its form in the composer slot. It turns
 * one loader whenever it has words to say, the wait words taking the busy words' place and keeping
 * it, since a waiting turn is still a live line; only its words rotate, so a rotating word means
 * "this is the live line" and nothing else. What it says, and whether it stands at all, is
 * `statusLineOf`'s to decide.
 *
 * The row stands in the reply's reading column on the reply's edge, like its words and the rows
 * that account for its work (ADR 0058): a line drawn on the pane's own edge instead starts a
 * column's width to the left of the reply wherever the pane is wider than the measure.
 */
export function StatusLine({
  text,
  seed = "",
  className,
  children,
}: {
  text?: string
  /** What the rotating word is drawn from, so a reply keeps its own while it streams. */
  seed?: string
  className?: string
  children?: ReactNode
}) {
  const kind = kindOf(text)
  const face = useCodeFace()
  return (
    <div
      className={cn(REPLY_EDGE, WORK_ROW_CLASS, face, className)}
      aria-live="polite"
      data-slot="status-line"
    >
      {text && <WorkSign />}
      <DressedWords
        text={text}
        kind={kind}
        seed={seed}
        slot="status-words"
        className="min-w-0 truncate"
      />
      {children}
    </div>
  )
}

/**
 * One word, drawn twice (ADR 0087, ADR 0196): the rotating word the eye reads, and the plain state
 * the screen reader is told instead. The reply's foot and the bar over the thread both render this,
 * so the rotation, its `aria-hidden` and its `sr-only` plain state have one implementation.
 */
export function DressedWords({
  text,
  kind,
  seed,
  slot,
  className,
}: {
  /** The line's words, where it has any: a line that says only a count draws none. */
  text?: string
  /** The work the words name, where they are one of the two the pool dresses. */
  kind?: BusyKind
  seed: string
  /** The `data-slot` the drawn word carries, so a screen and a test can find its own. */
  slot: string
  className?: string
}) {
  const word = useBusyWord(kind, seed) ?? text
  return (
    <>
      {word && (
        <span
          className={className}
          // A rotating word is the line's flavour; the state is what a reader is told, below.
          aria-hidden={kind ? true : undefined}
          data-slot={slot}
        >
          {word}
        </span>
      )}
      {kind && <span className="sr-only">{PLAIN_STATE[kind]}</span>}
    </>
  )
}

/**
 * The line a thread draws, once (ADR 0076): what `statusLineOf` / `threadLineOf` decided the row
 * says, and the count of subagents at work where that decision put it — riding the words as a
 * suffix after the line's own dot, or standing alone with the line's loader. Every caller draws the
 * row through here, so the reply's foot and the thread's own row cannot word or colour it
 * differently.
 */
export function LineRow({
  line,
  count,
  onOpen,
  seed,
  className,
}: {
  line: FootLine
  /** How many subagents the session has at work. */
  count: number
  /** Where a press on the count leads; without it the count is not drawn. */
  onOpen?: () => void
  seed?: string
  className?: string
}) {
  const suffixed = line.count === "suffix"
  const place = suffixed ? "suffix" : line.countLoader ? "alone-loading" : "alone"
  return (
    <StatusLine text={line.text} seed={seed} className={className}>
      {line.count !== "none" && onOpen && (
        <>
          {suffixed && (
            <span aria-hidden data-slot="status-separator" className="text-info">
              ·
            </span>
          )}
          <SubagentCount
            count={count}
            onOpen={onOpen}
            place={place}
            className={suffixed ? "-my-2.5" : undefined}
          />
        </>
      )}
    </StatusLine>
  )
}
