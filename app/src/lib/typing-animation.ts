/**
 * The reply typing animation, as this device draws it: **on unless a developer turned it off.**
 * Developer Settings' **Typing animation** switch is the one fact — `useReveal` paces a reply's words
 * before it, and with it off hands the whole text back on the render it arrives (ADR 0203, ADR 0262).
 *
 * On by default: a fresh install, a device whose settings row never wrote the field and a row from
 * before the switch all type, so the switch is a preview of the app without the pacing rather than a
 * change to what ships. It is local, and it decides the pace alone — a reply draws every word either
 * way, and what a reply puts around its words still arrives.
 *
 * A rule that imports nothing, so `scripts/test-typing-animation.mjs` reads it with no database and
 * no DOM, as `afk-mode.ts` and `list-screens.ts` are read. `typing-animation-provider.tsx` keeps the
 * same answer live for a thread.
 */

/** Whether a reply's words are paced out word by word: `typingAnimation` is the switch, and an
 * unread or absent row types. */
export function typingShown(settings: { typingAnimation?: boolean } | null | undefined): boolean {
  return settings?.typingAnimation !== false
}
