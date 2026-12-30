import { memo, type ReactNode } from "react"

import { DressedWords } from "@/components/chat/status-line"
import type { BusyKind } from "@/lib/busy-words"

/**
 * A chat's decided line, as the bar draws it: the away sentence, the thread's own live word, or the
 * bot's presence, whichever `barLine` answered, and a canvas's own node where the screen draws its
 * line itself.
 *
 * A line the reply's foot also draws wears the same rotating word from the same seed, through the
 * one `DressedWords` both render, so the title and the foot cannot say two words for one moment; the
 * rotation is the eye's, and the plain state is what a reader is told (ADR 0087). The line is a
 * polite live region of its own, beside the title's control rather than inside it: a live region
 * inside a button becomes part of its name (ADR 0196).
 *
 * It takes primitives rather than the line object and is memoised: a streamed token rebuilds the
 * route's line, and a bar whose word and seed have not moved has nothing to draw again.
 */
export const BarLineNode = memo(function BarLineNode({
  words,
  kind,
  seed,
  node,
  away,
}: {
  words?: string
  kind?: BusyKind
  seed: string
  /** A line a screen draws itself, in place of words: the canvas's name, version and read mark. */
  node?: ReactNode
  /** The host being away: the line is that sentence alone. */
  away?: true
}) {
  if (node) {
    return (
      <span
        role="status"
        data-slot="bar-line"
        data-away={away || undefined}
        className="flex min-w-0 items-center gap-1.5"
      >
        {node}
      </span>
    )
  }
  return (
    <span
      role="status"
      data-slot="bar-line"
      data-away={away || undefined}
      className="min-w-0 truncate"
    >
      <DressedWords text={words} kind={kind} seed={seed} slot="bar-word" />
    </span>
  )
})
