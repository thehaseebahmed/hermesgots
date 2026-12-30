/**
 * The app's marker: a small dot, with a soft glow when it wants the eye. One component so every
 * surface that says "there is something here you have not read" — a list row at its end, in the
 * time's place, and the sidebar's feature rows — wears the same mark, and so the glow is a decision
 * taken once rather than hand-rolled into every row.
 *
 * `tone` is the ink it is drawn in: the news blue for something unread, and the destructive ink for a
 * row whose mark is a failure rather than news (the Routines row, ADR 0201) — which is why the mark
 * is not "unread" wherever it is drawn.
 *
 * `glow` is the mark's louder state, for a dot that must carry across a screen; without it the dot
 * is flat, for a surface where a halo would compete with what it sits on. A reader who asked for
 * reduced motion gets the flat dot: the glow is decoration, and the mark says the same either way.
 */
import { cn } from "@/lib/utils"

/** The words the marker is said in where it is not drawn: an sr-only span, a row's spoken name. */
export const NEW_ACTIVITY = "New activity"

/** A row's own label with the news it carries, for the spoken name a rail's link wears. A row whose
 * dot is a state rather than news (Routines, ADR 0201) hands its own words. */
export const newsName = (label: string, words = NEW_ACTIVITY) =>
  `${label}, ${words.toLowerCase()}`

/**
 * The ink a mark is drawn in: `info` for news a reader has not caught up with, `destructive` for a
 * row whose mark is a failure — the same red the app draws a failure in everywhere else.
 */
export type MarkerTone = "info" | "warning" | "destructive"

/** Each tone's dot and the halo it throws, so one mark cannot be red in one place and blue in another. */
const TONE: Record<MarkerTone, { dot: string; halo: string }> = {
  info: { dot: "bg-info", halo: "shadow-[0_0_6px_1px_var(--info)]" },
  warning: { dot: "bg-warning", halo: "shadow-[0_0_6px_1px_var(--warning)]" },
  destructive: { dot: "bg-destructive", halo: "shadow-[0_0_6px_1px_var(--destructive)]" },
}

/**
 * The mark as a row's trailing slot draws it: the words a reader who cannot see the dot is told, and
 * the dot itself. One shape for a list row's end and the sidebar's, so the two cannot say it
 * differently, and `className` is the placement the dot wears.
 */
export function UnreadNews({
  words = NEW_ACTIVITY,
  tone,
  className,
}: {
  /** What the mark says in words: the news, or a state the row names itself (Routines, ADR 0201). */
  words?: string
  /** The ink it is drawn in, as `UnreadDot` takes it. */
  tone?: MarkerTone
  /** The dot's placement, as `UnreadDot` takes it. */
  className?: string
}) {
  return (
    <>
      <span className="sr-only">{words}</span>
      <UnreadDot tone={tone} className={className} />
    </>
  )
}

/**
 * What a sidebar row reports at its end: the dot it wears and, for a row whose dot is a state rather
 * than news (Routines, ADR 0201), the words that state is spoken as. One shape for the four news rows
 * and the Routines row, so a row is never asked which of two kinds it is — whether it wears the dot
 * is one question (`wearsDot`) and what it is called is another (`spokenNews`).
 */
export type SidebarNews = { dot: true; words?: string; tone?: MarkerTone }

/** The news a row's count of unread things makes: the dot, in the app's own words for it. */
export const newsOf = (unread: number | boolean): SidebarNews | undefined =>
  unread ? { dot: true } : undefined

/** Whether this row's news is drawn at all: the dot at its end, or on its mark on the rail. */
export const wearsDot = (news?: SidebarNews) => news?.dot === true

/** What the row's mark is spoken as, where the dot cannot stand beside a name: its own words, or the
 * news every unread row says. */
export const spokenNews = (news?: SidebarNews) => news?.words ?? NEW_ACTIVITY

export function UnreadDot({
  glow = true,
  tone = "info",
  className,
}: {
  /** The soft halo that makes the dot catch the eye. On unless a caller turns it off. */
  glow?: boolean
  /** The ink it is drawn in: the news blue, or the destructive red a failure wears. */
  tone?: MarkerTone
  /** Placement, a ring that separates it from what it overlaps, and the row's own spacing. */
  className?: string
}) {
  const ink = TONE[tone]
  return (
    <span
      data-unread
      aria-hidden
      className={cn(
        "block size-2 shrink-0 rounded-full",
        ink.dot,
        glow && ink.halo,
        glow && "motion-reduce:shadow-none",
        className,
      )}
    />
  )
}
