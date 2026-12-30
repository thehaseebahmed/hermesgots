/**
 * A conversation's `…`, drawn once for every bar that trails one (ADR 0196, G7).
 *
 * The order is this component's rather than a caller's: what stands above the groups, then the marks
 * it may offer, then the destructive pair — a separator wherever two groups meet. A list holding
 * nothing draws neither itself nor its separator, so a menu of one group is one group rather than a
 * group under a rule. That is the whole point: five screens offer five different sets of the same
 * actions, and a reader who learns the order on one reads the next without looking.
 *
 * Each row is the app's own `DropdownMenuItem` at the app's 44px floor, and the group that ends
 * things wears `variant="destructive"` — the app's one way of saying a press cannot be taken back.
 * The group is the rule and a row does not carry its own ink: an item is one action, and what it
 * ends is what the group it stands in says. The control is `HeaderMenu`, so the trigger, Escape and
 * a press outside close it the way every other menu in the app does.
 *
 * What a press writes is the caller's: a menu is what the screen offers, and the record belongs to
 * the screen that knows it.
 */
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BotIcon,
  ListChecksIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  type LucideIcon,
} from "lucide-react"
import { Fragment } from "react"

import { HeaderMenu } from "@/components/header-menu"
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { HEADER_BUTTON } from "@/lib/layout"
import { cn } from "@/lib/utils"

/** One row a bar's `…` offers: what it says, the mark it draws, and the press it answers. */
export interface BarMenuItem {
  /** Stable across renders, so a list is read as the actions it holds rather than by position. */
  id: string
  label: string
  icon: LucideIcon
  onSelect: () => void
}

/** The Pin row a `…` offers on anything it can mark: `Pin`, or `Unpin` where the mark is on. The
 * row's press is the screen's — this is only the words and the mark, so no screen invents its own. */
export function pinItem(pinned: boolean | undefined, onSelect: () => void): BarMenuItem {
  return {
    id: "pin",
    label: pinned ? "Unpin" : "Pin",
    icon: pinned ? PinOffIcon : PinIcon,
    onSelect,
  }
}

/** The Archive row a `…` offers, and the way back: `Archive`, or `Unarchive` where the row is put
 * away. One builder for a chat, a session, a project and a canvas, so the four cannot drift. */
export function archiveItem(archived: boolean | undefined, onSelect: () => void): BarMenuItem {
  return {
    id: "archive",
    label: archived ? "Unarchive" : "Archive",
    icon: archived ? ArchiveRestoreIcon : ArchiveIcon,
    onSelect,
  }
}

/**
 * The Select row a list's `…` offers: the way into a selection for a reader with no finger to hold a
 * row with (a laptop's pointer). One builder, so the three lists that select word it and mark it the
 * same — a held finger is the other way in, and both land on the same mode.
 */
export function selectItem(onSelect: () => void): BarMenuItem {
  return { id: "select", label: "Select", icon: ListChecksIcon, onSelect }
}

/** The `Link a host` row the Chat list's `…` offers; Settings' hosts group is the other way in. */
export function linkHostItem(onSelect: () => void): BarMenuItem {
  return { id: "link", label: "Link a host", icon: PlusIcon, onSelect }
}

/** The `New bot` row a `…` offers when a connected host supports Hermes profile creation. */
export function newBotItem(onSelect: () => void): BarMenuItem {
  return { id: "new-bot", label: "New bot", icon: BotIcon, onSelect }
}

function Rows({
  items,
  danger = false,
}: {
  items: readonly BarMenuItem[]
  /** Whether this is the group that ends things, whose every row wears the destructive ink. */
  danger?: boolean
}) {
  return items.map((item) => {
    const Icon = item.icon
    return (
      <DropdownMenuItem
        key={item.id}
        data-bar-menu-item={item.id}
        variant={danger ? "destructive" : "default"}
        onClick={item.onSelect}
      >
        <Icon />
        {item.label}
      </DropdownMenuItem>
    )
  })
}

export function BarMenu({
  label,
  above = [],
  marks = [],
  danger = [],
  variant = "outline",
  className = cn(HEADER_BUTTON, "shrink-0 text-muted-foreground"),
  busy = false,
}: {
  /** What the menu's options are for, in words: `Chat options`. */
  label: string
  /** What stands above the groups — a project's Edit and AFK. */
  above?: readonly BarMenuItem[]
  /** The marks and states the screen may offer: Pin, Archive, Resolve. */
  marks?: readonly BarMenuItem[]
  /** The actions that end what the screen is showing: Delete, and the ending the caller names. */
  danger?: readonly BarMenuItem[]
  /** The trigger's fill: the bar's frosted `outline`, or `ghost` over a page already bare. */
  variant?: "outline" | "ghost"
  /** The trigger's whole class where a bar holds its own measure — a meeting's round control. */
  className?: string
  /** A row the reader pressed that is still working: the glyph spins until the caller is done. */
  busy?: boolean
}) {
  // A group holding nothing is absent, and the rule is drawn wherever two groups are left meeting
  // — so a menu with no marks still separates what stands above it from what ends it.
  const groups = [{ items: above }, { items: marks }, { items: danger, danger: true }].filter(
    (group) => group.items.length > 0,
  )

  return (
    <HeaderMenu label={label} variant={variant} className={className} busy={busy}>
      {groups.map((group, index) => (
        <Fragment key={index}>
          {index > 0 && <DropdownMenuSeparator />}
          <Rows items={group.items} danger={group.danger} />
        </Fragment>
      ))}
    </HeaderMenu>
  )
}
