import type { AriaRole, ReactNode } from "react"
import { CheckIcon, PlusIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/** One pill of a sideways-scrolling row: 44px so a thumb hits it, shrink-0 so the row scrolls. */
export function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors",
        active
          ? "border-foreground bg-foreground text-background"
          : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  )
}

/**
 * The strip a row of `Chip`s lives in: sideways, never wrapped, no scrollbar. The cards New project
 * picks from are the same strip, so it also takes the role that says what its children are — a
 * `radiogroup` of faces rather than a `group` of filters — and a `className` whose bleed and grid
 * classes win over the defaults through `cn`'s tailwind merge.
 */
export function ChipRow({
  label,
  children,
  className,
  role = "group",
}: {
  label: string
  children: ReactNode
  /** For a row that passes beneath something: the trailing padding is where the hidden chips go. */
  className?: string
  /** What the row is to assistive tech: a group of filters, or the radiogroup a set of cards is. */
  role?: AriaRole
}) {
  return (
    <div
      className={cn("-mx-4 no-scrollbar flex gap-2 overflow-x-auto px-4", className)}
      role={role}
      aria-label={label}
    >
      {children}
    </div>
  )
}

/**
 * Pills any number of which are on, each a checkbox: the kinds of source, a visit's diets. What is
 * drawn is what the selection holds — a value naming an id this row does not offer is dropped, so a
 * chip cannot be off while the answer counts it.
 */
export function CheckChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { id: T; name: string }[]
  value: T[]
  onChange: (value: T[]) => void
}) {
  const chosen = value.filter((id) => options.some((option) => option.id === id))
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map((option) => {
        const on = chosen.includes(option.id)
        return (
          <button
            key={option.id}
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() =>
              onChange(on ? chosen.filter((id) => id !== option.id) : [...chosen, option.id])
            }
            className={cn(
              "flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors",
              on ? "border-primary/40 bg-primary/10 font-medium" : "text-muted-foreground",
            )}
          >
            {on ? <CheckIcon className="size-4 text-primary" /> : <PlusIcon className="size-4" />}
            {option.name}
          </button>
        )
      })}
    </div>
  )
}
