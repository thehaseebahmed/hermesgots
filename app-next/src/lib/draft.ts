/**
 * The words being typed into a composer, kept outside React state so that a keystroke re-renders
 * the box and nothing above it. Chat's place hook runs inside the bot's hub, which draws every
 * place, so text held in its state re-ran the whole hub on every key. The hub holds the `Draft`,
 * reads it when it sends, and subscribes only to what changes how it draws: `useDraftWith` hands
 * back a value picked from the words, and the hub draws again only when that value changes.
 */
import { useSyncExternalStore } from "react"

export class Draft {
  #words: string
  /**
   * Where the caret is, which is where a `/` or `@` menu reads its word: the end of the words after a
   * set from code, and nowhere while a range is selected. `pickToken` decides whether a word is
   * under it.
   */
  #at: number | "end" | null = "end"
  /** Escape closed the menu: no caret opens it again until the next edit. */
  #shut = false
  #listeners = new Set<() => void>()

  constructor(words = "") {
    this.#words = words
  }

  /** The words now. Read in a handler; drawing reads them through a hook. */
  get = () => this.#words

  /** The caret the menu reads its word at, or null while no menu may open. */
  at = () => (this.#shut ? null : this.#at === "end" ? this.#words.length : this.#at)

  set = (next: string | ((words: string) => string)) => {
    const words = typeof next === "function" ? next(this.#words) : next
    if (words === this.#words) return
    this.#words = words
    this.#at = "end"
    this.#shut = false
    this.#tell()
  }

  /** The words as the reader typed them, with the caret where the edit left it. */
  edit = (words: string, caret?: number | null) => {
    const at = caret ?? "end"
    if (words === this.#words && at === this.#at && !this.#shut) return
    this.#words = words
    this.#at = at
    this.#shut = false
    this.#tell()
  }

  /**
   * Words from code with the caret set inside them, such as a pick from the menu landing mid-message.
   * The field is handed its words first, so drawing them leaves the caret where it was put.
   */
  place = (words: string, caret: number, field?: HTMLTextAreaElement | null) => {
    if (field) {
      field.value = words
      field.setSelectionRange(caret, caret)
    }
    if (words === this.#words && this.#at === caret) return
    this.#words = words
    this.#at = caret
    this.#shut = false
    this.#tell()
  }

  /**
   * The caret moved without an edit: the menu follows it, open on a word the caret sits in and shut
   * off one or over a selected range.
   */
  moved = (start: number, end = start) => {
    const at = start === end ? start : null
    const was = this.#at === "end" ? this.#words.length : this.#at
    if (at === was) return
    this.#at = at
    this.#tell()
  }

  /** Escape: no menu until the next edit. */
  close = () => {
    if (this.#shut) return
    this.#shut = true
    this.#tell()
  }

  #tell() {
    for (const listener of this.#listeners) listener()
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }
}

/** The words, for the box that shows them: it draws on every key. */
export function useDraftWords(draft: Draft) {
  return useSyncExternalStore(draft.subscribe, draft.get, draft.get)
}

/**
 * A value picked from the words (and the caret a menu reads at), which draws again only when it
 * changes. `pick` must answer a value that compares equal by `Object.is` for equal words, such as a
 * boolean or a string.
 */
export function useDraftWith<T extends string | number | boolean | null | undefined>(
  draft: Draft,
  pick: (words: string, at: number | null) => T,
) {
  const read = () => pick(draft.get(), draft.at())
  return useSyncExternalStore(draft.subscribe, read, read)
}
