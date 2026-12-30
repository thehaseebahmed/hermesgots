import type { ReactNode } from "react"

/**
 * The mark a screen's bar wears in its head slot: one 40px muted disc around one glyph, drawn by a
 * project's bar and a room's bar alike, so the two screens say what they are in the same shape
 * (ADR 0215).
 *
 * `name` is the `data-head` a test reads the mark by, and the glyph is the caller's own. Hidden from a
 * screen reader, since the bar's title already says which screen this is.
 */
export function HeadMark({ name, children }: { name: string; children: ReactNode }) {
  return (
    <span
      data-head={name}
      aria-hidden
      className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground"
    >
      {children}
    </span>
  )
}
