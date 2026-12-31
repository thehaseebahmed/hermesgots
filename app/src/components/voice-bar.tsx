/**
 * The composer's voice bar, drawn inside the same `ComposerBox`: Cancel sits on the left, the
 * waveform and elapsed time (or the transcribing line, or why a take failed) sit in the centre,
 * and Stop + Send (or Retry) sit on the right in the exact 44 px slots the typing composer uses,
 * so switching to voice never jumps the controls.
 */
import { ArrowUpIcon, RotateCwIcon, SquareIcon, XIcon } from "lucide-react"
import { useEffect, useRef, type MouseEvent, type ReactNode } from "react"

import { Elapsed, Meter } from "@/components/take-meter"
import { keyboardClick } from "@/lib/keyboard-click"
import { cn } from "@/lib/utils"
import { COMPOSER_CONTROLS_ROW } from "./composer"

export type VoiceState = "listening" | "hearing" | "failed"

const ROUND = "inline-flex size-11 shrink-0 items-center justify-center rounded-full"

export function VoiceBar({
  state,
  ariaLabel = "Talking to the bot",
  levels,
  startedAt,
  failure,
  writing,
  onCancel,
  onStop,
  onSend,
  end,
  stopGuideAnchor,
  retryGuideAnchor,
  onRetry,
  under = false,
}: {
  ariaLabel?: string
  state: VoiceState
  levels?: number[]
  startedAt?: number
  /** Why the take failed: the bar's one line while it is failed. */
  failure?: string
  /** What is written while the take is finishing, where a local take says "Writing" or "Tidying". */
  writing?: string
  onCancel: () => void
  onStop: () => void
  onSend: () => void
  /** Takes Send's place, as Lineup's box does to say who it sends to. */
  end?: ReactNode
  stopGuideAnchor?: string
  retryGuideAnchor?: string
  onRetry: () => void
  /** Drawn under the words field rather than in its place: one controls row, no composer-height pad. */
  under?: boolean
}) {
  // Escape cancels the take, read before anything else that listens for it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [onCancel])

  // The bar takes the mic's place under the finger, so the press that started the take ends with a
  // click on whatever button sits there now: only a press that began on the bar counts.
  const pressed = useRef(false)
  const here = (action: () => void) => (event: MouseEvent) => {
    if (pressed.current || keyboardClick(event)) action()
  }
  const hearing = state === "hearing"
  const failed = state === "failed"

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-slot="voice-bar"
      onPointerDownCapture={() => (pressed.current = true)}
      className={cn("flex flex-col justify-center", under ? "min-h-[50px]" : "min-h-[90px]")}
    >
      <div className={COMPOSER_CONTROLS_ROW}>
        <button
          type="button"
          aria-label={failed ? "Dismiss" : "Cancel"}
          onClick={here(onCancel)}
          className={cn(ROUND, "text-muted-foreground hover:bg-accent")}
        >
          <XIcon className="size-5" />
        </button>
        <div
          aria-live="polite"
          className="flex h-6 min-w-0 flex-1 items-center justify-center gap-3 overflow-hidden px-2"
        >
          {failed ? (
            <p role="alert" className="min-w-0 truncate text-sm leading-snug text-destructive-ink">
              {failure ?? "Couldn’t write down what you said."}
            </p>
          ) : hearing ? (
            <span className="min-w-0 truncate text-sm text-muted-foreground motion-safe:animate-pulse">
              {writing ?? "Writing down what you said…"}
            </span>
          ) : (
            <>
              <span className="flex shrink-0 items-center gap-[3px]">
                <Meter levels={levels} />
              </span>
              {startedAt !== undefined && <Elapsed since={startedAt} />}
            </>
          )}
        </div>
        <span className="flex shrink-0 items-center gap-0.5">
          {failed ? (
            <button
              type="button"
              data-setup-anchor={retryGuideAnchor}
              onClick={here(onRetry)}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-(--hub) px-4 text-sm font-medium whitespace-nowrap text-primary-foreground"
            >
              <RotateCwIcon aria-hidden className="size-4" />
              Retry
            </button>
          ) : (
            <>
              <button
                type="button"
                aria-label="Stop"
                data-setup-anchor={stopGuideAnchor}
                disabled={hearing}
                onClick={here(onStop)}
                className={cn(ROUND, "text-foreground hover:bg-accent disabled:opacity-50")}
              >
                <SquareIcon className="size-3.5 fill-current" />
              </button>
              {end ?? (
                <button
                  type="button"
                  aria-label="Send"
                  disabled={hearing}
                  onClick={here(onSend)}
                  className={cn(ROUND, "bg-(--hub) text-primary-foreground disabled:opacity-50")}
                >
                  <ArrowUpIcon className="size-5" />
                </button>
              )}
            </>
          )}
        </span>
      </div>
    </div>
  )
}
