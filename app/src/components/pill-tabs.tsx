/** A row of pills that narrows the list under it to one kind. It scrolls sideways where it must. */
import { cn } from "@/lib/utils"

export interface PillTab<T extends string> {
  value: T
  label: string
}

export function PillTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string
  tabs: readonly PillTab<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4"
    >
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={tab.value === value}
          onClick={() => onChange(tab.value)}
          className={cn(
            "h-11 shrink-0 rounded-full px-3.5 text-sm whitespace-nowrap",
            tab.value === value
              ? "bg-foreground font-semibold text-background"
              : "bg-muted font-medium text-muted-foreground",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
