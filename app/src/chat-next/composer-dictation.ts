/**
 * Where a dictated take lands inside words already in the composer. A take keeps the field it was
 * started in: the words before the caret and after it stay where they were, the new words slot
 * between them, and the old words keep their ranges so the field can tint them differently while
 * the take is in play.
 */

/** The field's words and the caret a take started from. */
export interface DictationPlan {
  /** The words before the caret when the take started. */
  before: string
  /** The words after the caret when the take started. */
  after: string
  /** Spacing added so the new words never glue to a word already there. */
  lead: string
  tail: string
  /** The caret the take started at, inside the original words. */
  at: number
}

/** The field after the words land, with the caret after them. */
export interface LandedWords {
  text: string
  caret: number
}

/** A run of the field's characters, by offset in the landed text. */
export interface TextSpan {
  start: number
  end: number
}

/** What the composer needs to keep its field during a take and tint the words that were there. */
export interface DictationField {
  /** The bar stands under the words field rather than in its place. */
  keep: boolean
  /** The words that were in the box before the take, at their places in the field now. */
  old: TextSpan[]
}

/** Plans where a take's words go in the box's words, starting from the caret it was begun at. */
export function planDictation(words: string, caret?: number | null): DictationPlan {
  const at = Math.max(0, Math.min(caret ?? words.length, words.length))
  const before = words.slice(0, at)
  const after = words.slice(at)
  return {
    before,
    after,
    at,
    lead: before && !/\s$/.test(before) ? " " : "",
    tail: after && !/^\s/.test(after) ? " " : "",
  }
}

/** Puts the heard words at the planned caret, with a space on either side where one is needed. */
export function landDictation(plan: DictationPlan, heard: string): LandedWords {
  const words = heard.trim()
  if (!words) {
    return { text: `${plan.before}${plan.after}`, caret: plan.at }
  }
  const text = `${plan.before}${plan.lead}${words}${plan.tail}${plan.after}`
  let caret = plan.before.length + plan.lead.length + words.length + plan.tail.length
  while (text[caret] === " ") caret += 1
  return { text, caret }
}

/** The ranges holding the words that were already in the box, at their places in the landed text. */
export function oldWordsOf(plan: DictationPlan, heard: string): TextSpan[] {
  const words = heard.trim()
  if (!words) {
    const length = plan.before.length + plan.after.length
    return length ? [{ start: 0, end: length }] : []
  }
  const { text } = landDictation(plan, words)
  const spans: TextSpan[] = []
  if (plan.before) spans.push({ start: 0, end: plan.before.length })
  if (plan.after) {
    spans.push({ start: text.length - plan.after.length, end: text.length })
  }
  return spans
}
