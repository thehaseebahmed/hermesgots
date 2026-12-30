/**
 * The app's sounds: the one door to tonette's `play`, and the hush while a microphone is open, so a
 * tap or a toast is never heard in a dictation, a meeting's recording or a call. `AppSounds` is what
 * makes buttons, switches and sheets sound by themselves; a result only the code knows is played
 * here, once it is there. What goes with which moment is DESIGN.md's **Sound**.
 */
import { useEffect, useSyncExternalStore } from "react"
import { play as sound, type SoundName } from "tonette"

let hushes = 0
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())

/** Quiet until the function it gives back is called; calling that twice counts once. */
export function hush() {
  let held = true
  hushes += 1
  changed()
  return () => {
    if (!held) return
    held = false
    hushes -= 1
    changed()
  }
}

const isHushed = () => hushes > 0

export function useHushed() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, isHushed)
}

/**
 * Plays a result, unless a microphone is open or nobody is looking at the app. It is called beside
 * the work it reports, so a device that can't make the sound never fails the work.
 */
export function play(name: SoundName) {
  if (isHushed() || document.visibilityState === "hidden") return
  try {
    sound(name)
  } catch (error) {
    console.debug("[gots] a sound didn’t play", error)
  }
}

/** A microphone's own two sounds, just before the hush it brings and just after. */
export function useMicSounds(open: boolean, on: SoundName = "record", off: SoundName = "stop") {
  useEffect(() => {
    if (!open) return
    play(on)
    const release = hush()
    return () => {
      release()
      play(off)
    }
  }, [open, on, off])
}
