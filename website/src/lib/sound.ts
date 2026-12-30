/**
 * The scenes' sounds: the app's own set (tonette), off until the reader presses the nav's button. A
 * browser plays nothing before a press, and the choice isn't kept for the next visit, since a button
 * that said on over a silent page would be wrong.
 *
 * One story is heard at a time. With sound on the scenes under the hero take turns (`takeTurn`), so
 * two cards side by side play one after the other, and the hero's loop is quiet while one has it.
 */
import { play, type SoundName } from "tonette/vanilla"

let on = false
let turn: Element | null = null
const listeners = new Set<() => void>()

export const isSoundOn = () => on

export function setSoundOn(next: boolean) {
  if (next === on) return
  on = next
  turn = null
  listeners.forEach((listener) => listener())
  if (on) sound("toggle")
}

export function onSoundChange(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Whether a scene may start its story now. Without sound every scene may. */
export function takeTurn(scene: Element) {
  if (!on) return true
  turn ??= scene
  return turn === scene
}

export function leaveTurn(scene: Element) {
  if (turn === scene) turn = null
}

/** A scene's sound, heard only while it is the scene's turn. */
export function cue(scene: Element, name: SoundName) {
  if (on && takeTurn(scene)) sound(name)
}

/** The hero's sound, heard while no scene under it has the turn. */
export function heroCue(name: SoundName) {
  if (on && !turn) sound(name)
}

function sound(name: SoundName) {
  if (document.visibilityState === "hidden") return
  try {
    play(name)
  } catch (error) {
    console.debug("[gots] a sound didn’t play", error)
  }
}
