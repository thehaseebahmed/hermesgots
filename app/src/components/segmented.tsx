/**
 * A switch of two or three labelled parts with a sliding pill: a toolbar's filter and a
 * coding session's Mode switch draw the same control, so its height, gutter and pill stay in step.
 */
import type { KeyboardEvent } from "react"

import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

export interface SegmentedOption<T extends string> {
  value: T
  label: string
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  saving,
  className,
}: {
  label: string
  options: readonly SegmentedOption<T>[]
  value: T
  onChange?: (value: T) => void
  /** While a picked part is being saved: it spins, and the other parts are disabled. */
  saving?: boolean
  className?: string
}) {
  const at = options.findIndex((option) => option.value === value)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    if (saving || at < 0) return
    event.preventDefault()
    const step = event.key === "ArrowRight" ? 1 : -1
    const index = (at + step + options.length) % options.length
    const next = options[index]
    onChange?.(next.value)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus()
  }
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        "relative grid h-11 rounded-full bg-muted p-1 text-sm",
        options.length === 2 ? "grid-cols-2" : "grid-cols-3",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-1 left-1 rounded-full bg-background shadow-sm transition-transform motion-reduce:transition-none",
          options.length === 2 ? "w-[calc((100%-8px)/2)]" : "w-[calc((100%-8px)/3)]",
        )}
        style={{ transform: at > 0 ? `translateX(${at * 100}%)` : undefined }}
      />
      {options.map((option) => {
        const on = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={on}
            disabled={saving && !on}
            onClick={() => {
              if (!saving) onChange?.(option.value)
            }}
            className={cn(
              "relative inline-flex items-center justify-center gap-1.5 rounded-full whitespace-nowrap after:absolute after:inset-x-0 after:-inset-y-1",
              on ? "font-semibold" : "font-medium text-muted-foreground",
              saving && !on && "opacity-50",
            )}
          >
            {on && saving && <Spinner aria-hidden className="size-3.5" />}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
