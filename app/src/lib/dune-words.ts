/**
 * The Dune transcript's word bookkeeping, kept apart from the canvas so a rule about which words
 * animate can be checked without a browser.
 */

/** One recognised word in the transcript, in the order it was said. */
export interface DuneWordItem {
  id: number
  text: string
  /** Whether the word flies out of the mound into its place (words already there at mount do not). */
  fly: boolean
  /** Whether the word sharpens where it stands, because the feed took a word back from this place. */
  settle: boolean
  /** Its place among the words that arrived in the same batch, for staggering their flight. */
  order: number
}

/** What the transcript remembers between renders. */
export interface DuneWords {
  text: string | null
  items: DuneWordItem[]
  /** Words a cleared transcript is still wiping out. */
  leaving: DuneWordItem[] | null
  nextId: number
  mounted: boolean
  /** The id each place in the transcript holds, so a word the feed rewrites keeps its own. */
  slots: number[]
}

/** A fresh, empty transcript. */
export function emptyWords(): DuneWords {
  return { text: null, items: [], leaving: null, nextId: 1, mounted: false, slots: [] }
}

/**
 * Brings the transcript to `text`. A word keeps the id of the place it holds, because a feed that
 * streams from a live model rewrites the word it is still hearing: a rewrite is the same word, and
 * it must not fly in again. A place that has never held a word gets a fresh id, and that word is
 * the only one that flies. A word that lands on a place the feed had emptied settles there instead,
 * so it is seen arriving without being flown in from the mound a second time. Clearing the
 * transcript hands the old words to the leaving wipe and forgets every place, so the words said
 * after the clear fly fresh.
 */
export function reconcileWords(state: DuneWords, text: string): void {
  if (state.text === text) return
  const toks = text.split(/\s+/).filter(Boolean)
  const prev = state.items
  // The places are copied rather than written into: the caller hands a shallow copy of its state,
  // so a write here would reach the array the rendered state still holds.
  const slots = state.slots.slice()
  const items: DuneWordItem[] = []
  let firstNew = -1
  for (let i = 0; i < toks.length; i++) {
    let id = slots[i]
    if (id === undefined) {
      id = slots[i] = state.nextId++
      if (firstNew < 0) firstNew = i
    }
    const added = firstNew >= 0 && i >= firstNew
    const before = prev[i]
    items.push({
      id,
      text: toks[i],
      // A word that already flew stays flown, even where the feed rewrote it.
      fly: state.mounted && (added || (before?.id === id && before.fly)),
      // The place is known, but the feed had taken its word away: this one lands where it stood.
      settle: state.mounted && !added && !before,
      order: added ? i - firstNew : 0,
    })
  }
  state.leaving = !toks.length && prev.length && state.mounted ? prev : null
  state.slots = state.leaving ? [] : slots
  state.items = items
  state.text = text
}
