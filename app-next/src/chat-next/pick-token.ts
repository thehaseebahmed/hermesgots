/**
 * The `/` or `@` word the caret is in, which opens the composer's menu: the skills the bot can run,
 * or the threads and bots it can be pointed at. Only a sign that begins a word counts, so `and/or`,
 * `https://…` and an email address never open it. The word is read up to the caret, so a skill
 * picked earlier in the message opens the menu again once the caret is back in it.
 */
export interface PickToken {
  sign: "/" | "@"
  query: string
  /** Where the sign is. */
  start: number
  /** Where the word ends: the caret, or past it where the word goes on after the caret. */
  end: number
}

/** The token at `caret` (the end of the words where none is given). */
export function pickToken(text: string, caret = text.length): PickToken | null {
  const at = Math.max(0, Math.min(caret, text.length))
  const match = /(^|\s)([/@])([^\s/@]*)$/.exec(text.slice(0, at))
  if (!match) return null
  const rest = /^[^\s/@]*/.exec(text.slice(at))?.[0] ?? ""
  return {
    sign: match[2] as "/" | "@",
    query: match[3],
    start: match.index + match[1].length,
    end: at + rest.length,
  }
}

/**
 * The message with the token's word swapped for what was picked, and a space after it to go on
 * typing (none added where the words after it already start with one), with where the caret goes:
 * past that space.
 */
export function withPick(text: string, token: PickToken, word: string) {
  const head = `${text.slice(0, token.start)}${token.sign}${word}`
  const rest = text.slice(token.end)
  const words = /^\s/.test(rest) ? `${head}${rest}` : `${head} ${rest}`
  return { words, caret: head.length + 1 }
}

/** The items whose name or words hold the query, those that start with it first. */
export function ranked<T extends { name: string; sub?: string }>(items: T[], query: string): T[] {
  const q = query.toLowerCase()
  if (!q) return items
  const starts = items.filter((item) => item.name.toLowerCase().startsWith(q))
  const holds = items.filter(
    (item) =>
      !starts.includes(item) &&
      (item.name.toLowerCase().includes(q) || item.sub?.toLowerCase().includes(q)),
  )
  return [...starts, ...holds]
}

/** One matched `/skill` or `@reference` in the words the user is typing. */
export interface PickMark {
  start: number
  end: number
  kind: "skill" | "mention"
}

/** Characters that may follow a matched name: whitespace or punctuation, never another word letter. */
const AFTER_NAME = /[\s.,;:!?)\]}'"”’]/

/**
 * The `/skill` names the bot can run and the `@reference` names it was pointed at, with where they
 * sit in the composer's text. A sign starts a match only at a word boundary, as `pickToken` does,
 * so `and/or`, `https://…` and an email address stay plain words.
 */
export function pickMarks(
  text: string,
  skills: string[] = [],
  mentions: string[] = [],
): PickMark[] {
  if (!text) return []
  const skillNames = [...new Set(skills.filter(Boolean))].sort((a, b) => b.length - a.length)
  const mentionNames = [...new Set(mentions.filter(Boolean))].sort((a, b) => b.length - a.length)
  const ends = (at: number) => at === text.length || AFTER_NAME.test(text[at])
  const marks: PickMark[] = []
  for (let i = 0; i < text.length; i += 1) {
    const sign = text[i]
    if ((sign !== "/" && sign !== "@") || (i > 0 && !/\s/.test(text[i - 1]))) continue
    const start = i + 1
    if (sign === "/") {
      const found = skillNames.find((name) => {
        const slice = text.slice(start, start + name.length)
        return slice.toLowerCase() === name.toLowerCase() && ends(start + name.length)
      })
      if (found) {
        marks.push({ start: i, end: start + found.length, kind: "skill" })
        i = start + found.length - 1
      }
    } else {
      const found = mentionNames.find(
        (name) => text.startsWith(name, start) && ends(start + name.length),
      )
      if (found) {
        marks.push({ start: i, end: start + found.length, kind: "mention" })
        i = start + found.length - 1
      }
    }
  }
  return marks
}
