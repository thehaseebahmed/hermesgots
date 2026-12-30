/**
 * A coding session's mode as the composer and its + menu draw it: the small badge on + for Plan
 * and Accept edits, and the icon beside the line that says what the picked mode does.
 */
import { MapIcon, PencilIcon, ZapIcon, type LucideIcon } from "lucide-react"

import type { SessionMode } from "@/lib/session-work"
import { cn } from "@/lib/utils"

const MODE_ICONS: Record<SessionMode, LucideIcon> = {
  plan: MapIcon,
  accept_edits: PencilIcon,
  auto: ZapIcon,
}

/** Solid badges cut out of the box; Accept edits is the plain badge with a ring. */
const BADGE_LOOK: Record<Exclude<SessionMode, "auto">, string> = {
  plan: "bg-merged text-primary-foreground ring-2 ring-muted",
  accept_edits: "bg-background text-muted-foreground ring-1 ring-border",
}

const LINE_LOOK: Record<SessionMode, string> = {
  auto: "text-info-ink",
  plan: "text-merged",
  accept_edits: "text-muted-foreground",
}

/**
 * The mode as the 18px badge on the + button: icon only, hidden from screen readers. Auto, the
 * default, wears none.
 */
export function ModeBadge({ mode }: { mode: SessionMode }) {
  if (mode === "auto") return null
  const Icon = MODE_ICONS[mode]
  return (
    <span
      aria-hidden
      className={cn(
        "absolute right-1 bottom-1 flex size-[18px] items-center justify-center rounded-full",
        BADGE_LOOK[mode],
      )}
    >
      <Icon className="size-[11px]" strokeWidth={2.5} />
    </span>
  )
}

/** The mode's icon beside the line under the Mode switch. */
export function ModeLineIcon({ mode }: { mode: SessionMode }) {
  const Icon = MODE_ICONS[mode]
  return <Icon aria-hidden className={cn("size-[15px] shrink-0", LINE_LOOK[mode])} />
}
