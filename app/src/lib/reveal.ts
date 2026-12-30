import { createContext, useContext, useEffect, useRef, useState } from "react"

import { prefersReducedMotion } from "@/lib/media"

/** About 30 updates a second: often enough to read as typing, rarely enough to re-render Markdown. */
const FRAME_MS = 33
/** Each frame reveals this share of what's waiting, so a big chunk types out in a second or two. */
const CATCH_UP = 12
/**
 * The longest the typing takes, in frames — about a second and a half. Anything drawn after a reply's
 * words waits for them (ADR 0203), so a long paragraph must not hold a card back for longer than this.
 */
const CAP_FRAMES = 45

/**
 * Developer Settings' **Typing animation** switch, as the thread reads it: `false` stops the pacing,
 * so every reply stands whole on the render it arrives (ADR 0262). `undefined` is the settings row not
 * having answered yet, which types — the app ships typing, so the switch is a preview of the app
 * without it rather than a change to what happens by default. Where nothing provides a value at all —
 * a reply mounted on its own, as a component test mounts it — the typing reads as on, as it ships.
 *
 * Read once for the app by `typing-animation-provider.tsx`, and carried to every row here, because a
 * live query in each of a thread's hundreds of rows is what ADR 0206 refused for thoughts.
 */
export const TypingAnimation = createContext<boolean | undefined>(true)

/** The end of the word that `index` falls in, so text never stops mid-word. */
function wordEnd(text: string, index: number) {
  if (index >= text.length) return text.length
  const space = text.slice(index).search(/\s/)
  return space < 0 ? text.length : index + space
}

/** What one frame of the typing gets through: a share of what's waiting, and never fewer than the
 * whole text needs to finish within `CAP_FRAMES`. */
function stepOf(text: string, length: number) {
  return Math.max(
    1,
    Math.ceil((text.length - length) / CATCH_UP),
    Math.ceil(text.length / CAP_FRAMES),
  )
}

/**
 * Text as it grows, revealed a word at a time. Whatever's there on mount shows at once, so a chat
 * opened later never replays; replaced text (not a continuation) shows at once too. With the switch
 * off, the text is never paced at all: the hook hands back everything it is given.
 *
 * The text is never completed early: a reply draws the words it has and holds anything that comes
 * after them until they are done (ADR 0203), so this paces every word of a reply exactly once.
 */
export function useReveal(text: string) {
  const typing = useContext(TypingAnimation) !== false
  const [length, setLength] = useState(text.length)
  const shown = useRef({ text, length: text.length })

  useEffect(() => {
    const previous = shown.current
    // Switched off, the whole text is what stands, so the pacing's own place keeps up with it: turned
    // back on, only what arrives after that types, rather than the stretch drawn while it was off.
    if (
      !typing ||
      !text.startsWith(previous.text.slice(0, previous.length)) ||
      prefersReducedMotion()
    ) {
      shown.current = { text, length: text.length }
      setLength(text.length)
      return
    }
    shown.current = { text, length: previous.length }
    if (previous.length >= text.length) return
    let frame = 0
    let last = 0
    const tick = (now: number) => {
      const current = shown.current
      if (now - last >= FRAME_MS) {
        last = now
        const next = wordEnd(text, current.length + stepOf(text, current.length))
        current.length = next
        setLength(next)
      }
      if (current.length < text.length) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [text, typing])

  return typing ? text.slice(0, Math.min(length, text.length)) : text
}
