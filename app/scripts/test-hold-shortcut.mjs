/**
 * The Mac app's hold-to-dictate shortcut as the page records and names it, held to the shell's own
 * rules in `src-tauri/dictation/src/hold.rs`: the same keys, and the same shortcuts refused.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  RECORDING,
  SHORTCUT_KEYS,
  isModifier,
  record,
  shortcutName,
  shortcutProblem,
} from "../src/lib/hold-shortcut.ts"

const rust = readFileSync(new URL("../src-tauri/dictation/src/hold.rs", import.meta.url), "utf8")
const table = (name) => {
  const body = rust.slice(
    rust.indexOf(`const ${name}`),
    rust.indexOf("];", rust.indexOf(`const ${name}`)),
  )
  return [...body.matchAll(/\("([A-Za-z0-9]+)",/g)].map((match) => match[1])
}

test("the page offers exactly the keys the shell can hear", () => {
  assert.deepEqual([...SHORTCUT_KEYS].sort(), table("KEYS").sort())
  for (const code of table("MODIFIERS")) assert.ok(isModifier(code), code)
})

test("a shortcut reads as macOS writes one", () => {
  assert.equal(shortcutName(["AltRight"]), "Right ⌥")
  assert.equal(shortcutName(["Space", "ControlLeft"]), "⌃ Space")
  assert.equal(shortcutName(["MetaLeft", "ShiftLeft", "AltLeft", "KeyD"]), "⌥ ⇧ ⌘ D")
  assert.equal(shortcutName(["F13"]), "F13")
})

test("a shortcut that would type, or that the shell can't hear, is refused", () => {
  assert.equal(shortcutProblem(["AltRight"]), undefined)
  assert.equal(shortcutProblem(["ControlLeft", "Space"]), undefined)
  assert.equal(shortcutProblem(["F13"]), undefined)
  assert.match(shortcutProblem(["KeyD"]), /modifier/)
  assert.match(shortcutProblem(["AltLeft", "KeyD", "KeyF"]), /one key/)
  assert.match(shortcutProblem(["AltLeft", "MediaPlayPause"]), /can’t be part/)
  assert.match(shortcutProblem([]), /at least one/)
})

test("every key pressed while any is held joins, and letting go of the last one ends it", () => {
  let state = RECORDING
  state = record(state, "down", "ControlLeft")
  state = record(state, "down", "Space")
  state = record(state, "up", "Space")
  assert.equal(state.done, undefined, "Control is still down")
  state = record(state, "up", "ControlLeft")
  assert.deepEqual(state.done, ["ControlLeft", "Space"])
  // A new press after that starts afresh.
  state = record(state, "down", "AltRight")
  assert.deepEqual(state.keys, ["AltRight"])
  assert.equal(state.done, undefined)
  // An up for a key the recorder never saw go down is nothing.
  assert.equal(record(state, "up", "KeyQ"), state)
})
