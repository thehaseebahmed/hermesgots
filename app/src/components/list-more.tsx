import type { ReactNode } from "react"
import { ChevronDownIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * The one control a list ends with when it holds more than it draws: a ghost pill under the rows,
 * words over the page rather than a shape standing on it, with the chevron every next page wears.
 * A screen hands it the words a press says and what the press does — `disabled` keeps it while the
 * page it asks for is being read — so the pill reads the same wherever a list grows past a page.
 *
 * `slot` is the `data-slot` the press wears, where the screen's own reader selects it rather than
 * reading its words.
 */
export function ListMore({
  children,
  onClick,
  disabled,
  slot,
  className,
}: {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  slot?: string
  className?: string
}) {
  return (
    <Button
      variant="ghost"
      data-slot={slot}
      disabled={disabled}
      onClick={onClick}
      className={cn("h-11 self-center rounded-full px-4 text-muted-foreground", className)}
    >
      {children}
      <ChevronDownIcon className="size-4" aria-hidden />
    </Button>
  )
}
