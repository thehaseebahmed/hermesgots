import { ArrowLeftIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { HEADER_BUTTON } from "@/lib/layout"
import { cn } from "@/lib/utils"

/**
 * The round control a header leads back with. It always makes the same move as the platform's back
 * press on that screen — a step back to whatever opened it, and, where nothing did, the screen it names
 * put in its place (`lib/nav.ts`'s `up`) — so the control and the press cannot disagree, and no control
 * names a destination the reader never came from (ADR 0261). A screen whose way out is not a step gives
 * it `onClick` of its own: a sheet's close, or a page's own way back to its parent.
 *
 * `floating` is a header's, for one that covers what it scrolls over. `icon` is what the control leads
 * with, for a slot whose move is a different one: a thread put away leads with a cross, in the place a
 * phone's Back sits.
 *
 * It is borderless either way, as every icon control on a bar is (ADR 0189): where the header floats
 * the disc is the bar's own frosted ground (`HEADER_BUTTON`), and where it sits in the flow the ground
 * is the bar itself, so the control draws its glyph alone.
 */
export function BackButton({
  label,
  onClick,
  floating,
  icon = <ArrowLeftIcon />,
}: {
  label: string
  onClick?: () => void
  floating?: boolean
  icon?: ReactNode
}) {
  // One look in both places, read off the bar's own token (ADR 0189): a 44px round control with no
  // edge, and the frosted ground only where the header floats over what it scrolls.
  const look = cn(HEADER_BUTTON, "shrink-0", !floating && "bg-transparent backdrop-blur-none")
  return (
    <Button
      variant="outline"
      size="icon-lg"
      className={look}
      onClick={onClick}
      aria-label={label}
    >
      {icon}
    </Button>
  )
}
