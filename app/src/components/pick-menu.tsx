/**
 * The menu that opens over the composer while you type `/` or `@`: the skills the bot can run, or
 * the threads and bots you can point it at. A tap puts the pick into the message, and the keyboard
 * walks it from the words field (`usePickKeys`), which keeps focus throughout: the lit row is the
 * field's active descendant and is scrolled into view. Its rows scroll inside the rounded card, so
 * the scrollbar stays inside the corners.
 */
import type { LucideIcon } from "lucide-react"
import { useEffect, useId, type ReactNode, type RefObject } from "react"

import { cn } from "@/lib/utils"

export interface PickItem {
  key: string
  name: string
  sub?: string
  icon?: LucideIcon
  /** Custom leading mark — e.g. a bot's coin or a known external agent's vendor mark. */
  leading?: ReactNode
}

export function PickMenu<T extends PickItem>({
  label,
  items,
  note,
  onPick,
  active = -1,
  field,
}: {
  label: string
  items: T[]
  /** Said where there is nothing to pick: still reading, none, or no match. */
  note?: string
  onPick: (item: T) => void
  /** The row the keyboard has lit, which Tab or Enter picks; -1 for none. */
  active?: number
  /** The words field that drives the menu, told which row is lit. */
  field?: RefObject<HTMLTextAreaElement | null>
}) {
  const id = useId()
  const lit = active >= 0 && active < items.length ? `${id}-${active}` : undefined
  useEffect(() => {
    const node = field?.current
    if (!node) return
    node.setAttribute("aria-controls", id)
    node.setAttribute("aria-expanded", "true")
    if (lit) node.setAttribute("aria-activedescendant", lit)
    else node.removeAttribute("aria-activedescendant")
    if (lit) document.getElementById(lit)?.scrollIntoView?.({ block: "nearest" })
    return () => {
      node.removeAttribute("aria-controls")
      node.removeAttribute("aria-expanded")
      node.removeAttribute("aria-activedescendant")
    }
  }, [field, id, lit])
  return (
    <div
      id={id}
      role="listbox"
      aria-label={label}
      className="max-h-64 overflow-hidden rounded-3xl bg-popover shadow-lg ring-1 ring-border"
    >
      <div
        data-slot="pick-menu-scroll"
        className="flex max-h-64 flex-col overflow-y-auto p-1.5"
      >
        <p className="px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">{label}</p>
        {items.length === 0 && note && (
          <p className="px-2 pb-2 text-sm text-muted-foreground">{note}</p>
        )}
        {items.map((item, index) => (
          <button
            key={item.key}
            id={`${id}-${index}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            // The words field keeps focus, so typing carries on after a pick by pointer too.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(item)}
            className={cn(
              "flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 text-left hover:bg-accent",
              index === active && "bg-accent",
            )}
          >
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
              {item.leading ?? (item.icon ? <item.icon className="size-4" aria-hidden /> : null)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{item.name}</span>
              {item.sub && (
                <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
