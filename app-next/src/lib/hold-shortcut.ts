/**
 * The Mac app's hold-to-dictate shortcut: the keys a person holds, recorded from the keyboard as
 * `KeyboardEvent.code` names (`AltRight`, or `ControlLeft` and `Space`). The shell hears the same
 * names (`src-tauri/dictation/src/hold.rs`), whose key table `scripts/test-hold-shortcut.mjs` holds
 * this one to. Pure: no shell, no DOM.
 */

/** Each modifier's code and how it is written, in the order macOS writes them: ⌃ ⌥ ⇧ ⌘. */
const MODIFIERS: { code: string; mark: string; side?: "Left" | "Right" }[] = [
  { code: "Fn", mark: "fn" },
  { code: "ControlLeft", mark: "⌃" },
  { code: "ControlRight", mark: "⌃", side: "Right" },
  { code: "AltLeft", mark: "⌥" },
  { code: "AltRight", mark: "⌥", side: "Right" },
  { code: "ShiftLeft", mark: "⇧" },
  { code: "ShiftRight", mark: "⇧", side: "Right" },
  { code: "MetaLeft", mark: "⌘" },
  { code: "MetaRight", mark: "⌘", side: "Right" },
]

/** Every other key a shortcut can end in; the shell knows each one's macOS key code. */
export const SHORTCUT_KEYS: readonly string[] = [
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((letter) => `Key${letter}`),
  ..."0123456789".split("").map((digit) => `Digit${digit}`),
  ...Array.from({ length: 20 }, (_, i) => `F${i + 1}`),
  "Equal",
  "Minus",
  "BracketRight",
  "BracketLeft",
  "Enter",
  "Quote",
  "Semicolon",
  "Backslash",
  "Comma",
  "Slash",
  "Period",
  "Tab",
  "Space",
  "Backquote",
  "Backspace",
  "Escape",
  "Home",
  "PageUp",
  "Delete",
  "End",
  "PageDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowDown",
  "ArrowUp",
  "IntlBackslash",
]

export const DEFAULT_SHORTCUT: readonly string[] = ["AltRight"]

const SPOKEN: Record<string, string> = {
  Space: "Space",
  Enter: "↩",
  Tab: "⇥",
  Backspace: "⌫",
  Delete: "⌦",
  Escape: "esc",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  PageUp: "⇞",
  PageDown: "⇟",
  Home: "↖",
  End: "↘",
  Equal: "=",
  Minus: "-",
  BracketLeft: "[",
  BracketRight: "]",
  Quote: "'",
  Semicolon: ";",
  Backslash: "\\",
  IntlBackslash: "§",
  Comma: ",",
  Slash: "/",
  Period: ".",
  Backquote: "`",
}

export const isModifier = (code: string) => MODIFIERS.some((one) => one.code === code)

/** One key as a keycap reads: ⌥, Right ⌥, Space, D, F13. */
export function keyName(code: string): string {
  const modifier = MODIFIERS.find((one) => one.code === code)
  if (modifier) return modifier.side ? `${modifier.side} ${modifier.mark}` : modifier.mark
  if (code.startsWith("Key")) return code.slice(3)
  if (code.startsWith("Digit")) return code.slice(5)
  return SPOKEN[code] ?? code
}

/** The keys in the order a shortcut is written: modifiers as macOS orders them, then the key. */
export function orderKeys(keys: readonly string[]): string[] {
  const rank = (code: string) => {
    const at = MODIFIERS.findIndex((one) => one.code === code)
    return at < 0 ? MODIFIERS.length : at
  }
  return [...new Set(keys)].sort((a, b) => rank(a) - rank(b))
}

/** The shortcut as one line: “Right ⌥”, “⌃ Space”. */
export function shortcutName(keys: readonly string[]): string {
  return orderKeys(keys).map(keyName).join(" ")
}

const isFunctionKey = (code: string) => /^F([1-9]|1\d|20)$/.test(code)

/** Why these keys can't be held to talk, or undefined where they can. The shell asks the same. */
export function shortcutProblem(keys: readonly string[]): string | undefined {
  const unique = [...new Set(keys)]
  if (unique.length === 0) return "Press at least one key."
  const unknown = unique.find((code) => !isModifier(code) && !SHORTCUT_KEYS.includes(code))
  if (unknown) return `${unknown} can’t be part of a shortcut.`
  const others = unique.filter((code) => !isModifier(code))
  if (others.length > 1) return "Use one key besides the modifiers."
  if (others.length === 1 && others.length === unique.length && !isFunctionKey(others[0]))
    return "Add a modifier, like ⌥ or ⌃."
  return undefined
}

/**
 * The recorder: every key pressed while any is held joins the shortcut, and letting go of the
 * last one ends it. `done` carries the keys once they are all up.
 */
export interface Recording {
  held: string[]
  keys: string[]
  done?: string[]
}

export const RECORDING: Recording = { held: [], keys: [] }

export function record(state: Recording, kind: "down" | "up", code: string): Recording {
  if (!code || code === "Unidentified") return state
  if (kind === "down") {
    const fresh = state.done || state.held.length === 0
    const keys = fresh ? [] : state.keys
    return {
      held: state.held.includes(code) ? state.held : [...(fresh ? [] : state.held), code],
      keys: keys.includes(code) ? keys : [...keys, code],
    }
  }
  if (!state.held.includes(code)) return state
  const held = state.held.filter((one) => one !== code)
  return held.length ? { ...state, held } : { held, keys: state.keys, done: state.keys }
}
