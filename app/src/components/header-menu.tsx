/**
 * A screen bar's three-dot and the menu it opens, drawn once for every bar that trails one.
 *
 * The control is the app's own `DropdownMenu`, so Escape and a press outside close it the way every
 * other menu closes, and its trigger is a `HEADER_BUTTON` — an icon alone in the bar's trailing
 * corner, which is why the label has to be passed in words: nothing on screen says what the options
 * are for. The list itself is the caller's children, since a project's options have nothing in common
 * with a chat list's but the shape they are read in; `className` and `variant` are the one difference
 * the bars really have — a menu standing over a page wears the plain pill rather than the frosted
 * `HEADER_BUTTON` — so a bar keeps the look it had while sharing the wiring.
 *
 * `busy` is a row the caller pressed that is still working: the glyph becomes the app's one spinner
 * and the trigger takes no press until the caller says it is done, which is the only thing a bar can
 * say about a write that outlives the menu it started in.
 */
import { EllipsisIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Button, buttonVariants } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { HEADER_BUTTON } from "@/lib/layout"
import { cn } from "@/lib/utils"

/**
 * A bar's trailing icon control that opens one thing (Routines, Side Chats, Shared links): the
 * frosted bar button, an icon alone, so its label is the caller's `aria-label`.
 */
export const HEADER_ICON_BUTTON = cn(
  buttonVariants({ variant: "outline", size: "icon-lg" }),
  HEADER_BUTTON,
  "shrink-0 text-muted-foreground",
)

/**
 * A bar's `…` drawn without a ground of its own, as `BackButton` draws itself where its bar sits in the
 * flow (ADR 0189): the glyph alone on whatever the bar stands on. `HEADER_BUTTON`'s frosted disc is the
 * floating bar's ground, and over a pop-up's `bg-popover` its `bg-background/80` is a shade darker than
 * the bar it stands on.
 */
export const HEADER_MENU_BARE = cn(HEADER_BUTTON, "bg-transparent backdrop-blur-none")

export function HeaderMenu({
  label,
  children,
  variant = "ghost",
  className = HEADER_MENU_BARE,
  contentClassName = "min-w-48",
  busy = false,
}: {
  /** What its options are for, in words: `Project options`. */
  label: string
  /** The menu's items, in the order the screen offers them. */
  children: ReactNode
  /** The trigger's fill: the bar's frosted `outline`, or `ghost` over a page that is already bare. */
  variant?: "outline" | "ghost"
  /** The trigger's whole class where a bar holds its own measure; `HEADER_BUTTON` by default. */
  className?: string
  /** Layout only: the menu's own width. */
  contentClassName?: string
  /** A row that is still working: the glyph spins and the menu takes no press until it is done. */
  busy?: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={busy}
        render={
          <Button
            variant={variant}
            size="icon-lg"
            className={className}
            aria-label={label}
            aria-busy={busy || undefined}
          />
        }
      >
        {busy ? <Spinner /> : <EllipsisIcon />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={contentClassName}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
