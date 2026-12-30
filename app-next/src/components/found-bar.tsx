import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react"

/**
 * Over the box of a chat opened from search: which of its found messages this is, and the next.
 * A module of its own, since a chat loads it up front and the rest of Search is lazy.
 */
export function FoundBar({
  words,
  at,
  of,
  looking,
  onStep,
  onClose,
}: {
  words: string
  at: number
  of: number
  /** Older messages are still being read, so there may be more than `of`. */
  looking?: boolean
  onStep: (by: number) => void
  onClose: () => void
}) {
  const button =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-40 [&_svg]:size-5"
  return (
    <div
      role="group"
      aria-label={`Found “${words}”`}
      className="mx-auto flex h-12 w-full max-w-[420px] items-center rounded-full bg-popover pr-0.5 pl-4 shadow-sm ring-1 ring-border"
    >
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{words}</span>
      <span aria-live="polite" className="px-2 text-sm text-muted-foreground tabular-nums">
        {of ? `${at + 1} of ${of}${looking ? "+" : ""}` : "Looking…"}
      </span>
      <button
        type="button"
        aria-label="Earlier"
        disabled={of < 2}
        className={button}
        onClick={() => onStep(-1)}
      >
        <ChevronUpIcon />
      </button>
      <button
        type="button"
        aria-label="Later"
        disabled={of < 2}
        className={button}
        onClick={() => onStep(1)}
      >
        <ChevronDownIcon />
      </button>
      <button type="button" aria-label="Stop finding" className={button} onClick={onClose}>
        <XIcon />
      </button>
    </div>
  )
}
