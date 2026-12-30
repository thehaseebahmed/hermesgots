/**
 * What a chat's bar says under its title, decided once (ADR 0196, G3).
 *
 * The first of these that answers is the whole line: the host being away; else the words the
 * thread's own live row is showing; else what the screen says when nothing is live — a chat's bot's
 * presence, a session's repositories. Away says itself alone (G5), and a line that says only a count
 * of subagents has no words, so it falls through to the rest.
 *
 * One rule, so a screen cannot put a second wording under the title, and the bar and the reply's
 * foot cannot dress one state differently (`kind` comes from `busy-words.ts`'s one map).
 *
 * Import-free but for `away.ts`, `busy-words.ts`, `format.ts` and `thinking.ts`, so
 * `scripts/test-bar-line.mjs` runs it as a pure rule.
 */

import type { ReactNode } from "react"

import type { Message } from "@/lib/db"

import { awayLine } from "./away.ts"
import { type BusyKind, kindOf } from "./busy-words.ts"
import { replyActivity } from "./format.ts"
import { carriesCount, replyFacts, threadLineOf, type FootLine } from "./thinking.ts"

/** A decided line: the words it says, or the node a screen draws itself, and the work words are
 * dressed in where they name one. */
export interface BarLine {
  /** The line's words, where it is a string line. */
  words?: string
  /** A line a screen draws itself: the canvas's name, version and read mark. */
  node?: ReactNode
  kind?: BusyKind
  /** The host being away: this is that sentence, and nothing else rides it (G5). */
  away?: true
}

/**
 * What a thread hands the bar: the line it decided, and the seed its rotating word is drawn from —
 * the reply's own row id where the reply draws the line, else the chat's — so the bar draws the word
 * the foot draws rather than a second rotation that could say another word at the same moment.
 */
export interface ThreadLine {
  line: FootLine
  seed: string
}

/**
 * A thread's one live row as the bar over it repeats it (ADR 0196): the line `threadLineOf` decides
 * from the last reply and the count at work, and the seed its rotating word is drawn from — the
 * reply's own row id. One producer for both screens, so a change to the foot's facts cannot fix one
 * screen and leave the other wording its own line. `thinking.ts` decides the line itself; this is
 * where it is composed with the app's own words.
 */
export function threadLineFor(
  thread: readonly Message[] | undefined,
  running: number,
  chatId = "",
): ThreadLine | undefined {
  const reply = thread?.at(-1)
  const holds = Boolean(reply && carriesCount(reply))
  const facts = holds && reply ? replyFacts(reply, replyActivity(reply)) : undefined
  // A thread whose last row is the reader's own, or a reply that failed or was stopped, has no reply
  // to speak for it: the count of subagents at work stands alone on the thread's own row (ADR 0076),
  // and this is that row, so the seed is the chat's rather than a reply's.
  const line = threadLineOf({ running, ...(facts ? { reply: facts } : {}) })
  if (!line) {
    // A call of this reply runs: it has a row of its own under the reply, and that row says it by
    // pulsing its words (ADR 0092). Saying it here too would put a second live mark on one reply —
    // the spinner and "Using a tool…" the thread used to draw under a call it was already running
    // (ADR 0218) — so the thread draws no line while a call runs, and the bar falls to what the
    // screen says when nothing of the thread is live.
    if (facts?.runningCall) return undefined
    // With no call running, a reply that is thinking or writing has no row of its own saying it, and
    // the bar goes on saying what the thread is doing rather than falling to the bot's presence.
    const working = reply && reply.status === "streaming" ? replyActivity(reply) : undefined
    return working && reply
      ? { line: { text: working, count: "none", countLoader: false }, seed: reply.id }
      : undefined
  }
  return { line, seed: holds && reply ? reply.id : chatId }
}

export function barLine({
  away,
  online,
  thread,
  rest,
}: {
  /** This device could not reach the host. */
  away: boolean
  /** The device has a network, which is the only thing that tells a dead host from a dead device. */
  online: boolean
  /** The thread's own decided line, where it has one: its words are what the bar repeats. */
  thread?: ThreadLine
  /** What the screen says when nothing is live: a chat's presence, a session's repositories, or a
   * canvas's own line as a node where words alone cannot say it. */
  rest?: string | ReactNode
}): BarLine | undefined {
  const gone = awayLine(away, online)
  if (gone) return { words: gone, away: true }
  const said = thread?.line.text
  if (said) {
    const kind = kindOf(said)
    return kind ? { words: said, kind } : { words: said }
  }
  if (rest === undefined || rest === "") return undefined
  return typeof rest === "string" ? { words: rest } : { node: rest }
}
