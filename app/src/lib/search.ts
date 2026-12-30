/**
 * What Search finds and how: the things it looks through, the rule words match by, and how names and
 * what was found inside make one list. `plugin/search.py` holds the same rule, so a thing never
 * matches by name and then stops matching once its host answers: change both or neither.
 * Import-free, so a test and a story run it as the app does.
 */
import type { Bot } from "@/components/bots"

export type SearchKind =
  "chat" | "code" | "room" | "meeting" | "research" | "canvas" | "shelf" | "routine" | "project"

/** Something said or written inside a thing: a message, a line of a transcript, a finding. */
export interface Said {
  /** You said it. */
  mine?: boolean
  /** The name of whoever else did, where the source gives one. */
  by?: string
  text: string
  /** Where in it: a meeting's clock, a guide's chapter. */
  at?: string
}

/** One thing a bot holds, by the name this device knows it by. */
export interface Findable {
  id: string
  kind: SearchKind
  bot: Bot
  title: string
  /** Its own line, for a row found by its name. */
  line: string
  /** When it was last used, in ms: the order things stand in, newest first. */
  at: number
  /** That moment as a row prints it. */
  when: string
  /** Where it opens, under its bot's address. */
  to: string
  /** A canvas's bars, for the look at it. */
  bars?: number[]
  /** A bot's own chat: the bot itself already stands in the list by that name. */
  main?: boolean
}

/** Something to go to rather than read: a place, a bot, a setting. */
export interface Destination {
  id: string
  name: string
  what: "Place" | "Bot" | "Setting"
  bot?: Bot
}

/**
 * How a bot's host stands in a search: it answered, is still looking, is away, is on a plugin that
 * can't look inside, or couldn't this time.
 */
export type Answer = "in" | "asking" | "away" | "old" | "failed"
export type Unheard = Exclude<Answer, "in" | "asking">

/** Words found inside a thing: the newest place, what stood round it, and how many places there are. */
export interface Inside {
  thing: Findable
  said: Said
  round: Said[]
  count: number
}

/** A kind one bot's host holds more of than it answered. */
export interface Cut {
  bot: string
  kind: SearchKind
}

export interface Hit {
  thing: Findable
  /** By its name, which the device knows, or by words inside it. */
  by: "name" | "inside"
  said?: Said
  round: Said[]
  count: number
}

export interface Found {
  go: Destination[]
  named: Hit[]
  inside: Hit[]
}

export const NOTHING: Found = { go: [], named: [], inside: [] }

// -- Matching ----------------------------------------------------------------------------------

/** Folded one character at a time, so a place in the folded text is the same place in the original. */
const fold = (text: string) =>
  Array.from(text, (c) => {
    const plain = c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    return plain.length === c.length ? plain : c
  }).join("")

const WORD = /[\p{L}\p{N}]+/gu

export const wordsOf = (query: string): string[] => fold(query).match(WORD) ?? []

/** Whether every word starts a word of this text. */
export function matches(text: string, words: readonly string[]) {
  if (!words.length) return false
  const plain = fold(text)
  // Most texts hold none of the words at all, and saying so needs no list of theirs.
  if (!words.every((w) => plain.includes(w))) return false
  const held = plain.match(WORD) ?? []
  return words.every((w) => held.some((one) => one.startsWith(w)))
}

/** Where the typed words stand in a text, in order; neighbours join into one phrase. */
export function litRanges(text: string, words: readonly string[]): [number, number][] {
  if (!words.length) return []
  const found: [number, number][] = []
  for (const at of fold(text).matchAll(WORD)) {
    const most = Math.max(0, ...words.map((w) => (at[0].startsWith(w) ? w.length : 0)))
    if (!most) continue
    const last = found.at(-1)
    // Two found words side by side read as the phrase they are.
    if (last && /^\s+$/.test(text.slice(last[1], at.index))) last[1] = at.index + most
    else found.push([at.index, at.index + most])
  }
  return found
}

/**
 * The places in a thing's lines that hold the words, as a host answers them: the last one with the
 * line on either side, and how many there are. For what this device can look through itself.
 */
export function insideOf(
  thing: Findable,
  lines: readonly Said[],
  words: readonly string[],
): Inside | undefined {
  const held = lines.flatMap((line, i) => (matches(line.text, words) ? [i] : []))
  const at = held.at(-1)
  if (at === undefined) return undefined
  const round = lines.slice(Math.max(0, at - 1), at + 2)
  return { thing, said: lines[at], round, count: held.length }
}

// -- The list ----------------------------------------------------------------------------------

/** One list from the names on this device and what was found inside, each thing once. */
export function look(
  query: string,
  {
    go = [],
    things,
    inside = [],
  }: {
    go?: readonly Destination[]
    things: readonly Findable[]
    inside?: readonly Inside[]
  },
): Found {
  const words = wordsOf(query)
  if (!words.length) return NOTHING
  const within = new Map(inside.map((one) => [one.thing.id, one]))
  const named = things
    .filter((thing) => !thing.main && matches(thing.title, words))
    .map((thing): Hit => {
      const more = within.get(thing.id)
      within.delete(thing.id)
      return { thing, by: "name", round: more?.round ?? [], count: more?.count ?? 0 }
    })
  return {
    go: go.filter((to) => matches(to.name, words)),
    named,
    inside: [...within.values()].map((one): Hit => ({ ...one, by: "inside" })),
  }
}

/** A row's own id, which the field names the row the arrow keys stand on by. */
export const rowId = (id: string) => `found-${id}`

export const hitsOf = (found: Found): Hit[] => [...found.named, ...found.inside]

export interface Narrowing {
  bot?: string
  kind?: SearchKind
}

export const narrowed = (hits: Hit[], { bot, kind }: Narrowing) =>
  hits.filter((h) => (!bot || h.thing.bot.id === bot) && (!kind || h.thing.kind === kind))

/** Whether a host holds more than it answered of what is picked. A code session is a chat to it. */
export const cutShort = (cut: readonly Cut[], { bot, kind }: Narrowing) =>
  cut.some(
    (one) => (!bot || one.bot === bot) && (!kind || one.kind === (kind === "code" ? "chat" : kind)),
  )

/** The line a hit shows: the words that matched where they were inside, else the thing's own. */
export const lineOf = (hit: Hit) => hit.said?.text ?? hit.thing.line

/** Who said a line or where in the thing it stands, as a row writes it before the words. */
export const sayer = (said?: Said) => (said?.mine ? "You" : (said?.by ?? said?.at))

/** The hosts that couldn't look inside, with the bots on each, in the order the coins stand. */
export function unheard(bots: readonly Bot[], answers: Record<string, Answer>) {
  const hosts = new Map<string, { host: string; why: Unheard; bots: Bot[] }>()
  for (const b of bots) {
    const why = answers[b.id]
    if (!why || why === "in" || why === "asking") continue
    const key = `${b.origin ?? b.host}\n${why}`
    const row = hosts.get(key) ?? { host: b.host, why, bots: [] }
    row.bots.push(b)
    hosts.set(key, row)
  }
  return [...hosts.values()]
}

/** The searches made before with this one first, each once and the oldest dropped. */
export const withAsked = (before: readonly string[], words: string, most = 6) =>
  [words, ...before.filter((one) => fold(one) !== fold(words))].slice(0, most)
