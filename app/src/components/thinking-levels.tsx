/**
 * The effort levels, one row each, for the model chooser's Effort page. The row's word for no
 * thinking is None, the same word the meter and its slider use.
 */
import { CheckIcon } from "lucide-react"

import { EFFORT_WORDS, THINKING_LEVELS, THINKING_NOTES, type Thinking } from "@/lib/thinking-level"

export function ThinkingLevels({
  level,
  onPick,
}: {
  level: Thinking
  onPick?: (level: Thinking) => void
}) {
  return (
    <div role="menu" aria-label="Effort" className="flex flex-col">
      {THINKING_LEVELS.map((one) => (
        <button
          key={one}
          type="button"
          role="menuitemradio"
          aria-checked={one === level}
          onClick={() => onPick?.(one)}
          className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2.5 text-left hover:bg-accent"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{EFFORT_WORDS[one]}</span>
            <span className="block text-xs text-muted-foreground">{THINKING_NOTES[one]}</span>
          </span>
          {one === level && <CheckIcon className="size-4 shrink-0" aria-hidden />}
        </button>
      ))}
    </div>
  )
}
