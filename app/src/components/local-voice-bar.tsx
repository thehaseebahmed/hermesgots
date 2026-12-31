/**
 * The composer's local voice surface, drawn inside the same `ComposerBox`: the Dictation Dune
 * animation draws the mound heaving with the mic and carries each recognised word into the
 * transcript as it streams in. It opens smoothly from the two-row composer's height (90 px) with
 * transparent surface/border so there is no box swap or height shrink, and Cancel, Stop and Send
 * sit in the exact bottom-row slots as the typing composer.
 */
import { ArrowUpIcon, SquareIcon, XIcon } from "lucide-react"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react"

import { DictationDune } from "@/components/ui/dictation-dune"
import { DICTATION_FOOTER_INSET } from "@/lib/dune-layout"
import { keyboardClick } from "@/lib/keyboard-click"
import { useDuneTokens } from "@/lib/dune-tokens"
import { cn } from "@/lib/utils"

import { COMPOSER_CONTROLS_PAD, COMPOSER_TWO_ROW_HEIGHT } from "./composer"
import type { VoiceState } from "./voice-bar"

const ROUND = "inline-flex size-11 shrink-0 items-center justify-center rounded-full"

export function LocalVoiceBar({
  state,
  ariaLabel = "Talking to the bot",
  words,
  beforeWords,
  afterWords,
  levels,
  cleaning = false,
  hosted = false,
  onCancel,
  onStop,
  onSend,
  end,
  stopGuideAnchor,
}: {
  ariaLabel?: string
  state: Exclude<VoiceState, "failed">
  /** The recognised words so far, in order. */
  words: string[]
  /** Words already in the box before the caret: drawn muted before the take's words. */
  beforeWords?: string[]
  /** Words already in the box after the caret: drawn muted after the take's words. */
  afterWords?: string[]
  levels?: number[]
  /** Whether the Smart cleanup model is cleaning the finished words up. */
  cleaning?: boolean
  /** Live cloud speech, rather than speech heard on this device. */
  hosted?: boolean
  onCancel: () => void
  onStop: () => void
  onSend: () => void
  /** Takes Send's place, as Lineup's box does to say who it sends to. */
  end?: ReactNode
  stopGuideAnchor?: string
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

  // The bar takes the mic's place under the finger, so only a press that began here counts.
  const pressed = useRef(false)
  const here = (action: () => void) => (event: MouseEvent) => {
    if (pressed.current || keyboardClick(event)) action()
  }
  const tokens = useDuneTokens()
  const hearing = state === "hearing"
  const level = levels?.length ? Math.min(1, Math.max(...levels.slice(-3))) : undefined

  // The composer rests at its two-row height (90 px): the panel glides open from that height to the
  // Dune box's height, bottom-aligned so the controls stay under the finger while the transcript
  // unfolds above them. A resize of the box (phone to tablet) feeds the same transition.
  const shell = useRef<HTMLDivElement>(null)
  const [panelHeight, setPanelHeight] = useState(0)
  const [grown, setGrown] = useState(() => typeof requestAnimationFrame !== "function")
  useLayoutEffect(() => {
    const box = shell.current?.querySelector('[data-dune="box"]') as HTMLElement | null
    if (!box) return
    const measure = () => {
      const height = Math.round(box.getBoundingClientRect().height)
      if (height > 0) setPanelHeight(height)
    }
    measure()
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null
    observer?.observe(box)
    let inner = 0
    const frame =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            measure()
            inner =
              typeof requestAnimationFrame === "function"
                ? requestAnimationFrame(() => setGrown(true))
                : 0
          })
        : 0
    return () => {
      if (typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frame)
        cancelAnimationFrame(inner)
      }
      observer?.disconnect()
    }
  }, [])

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-slot="local-dictation"
      onPointerDownCapture={() => (pressed.current = true)}
      className="overflow-hidden rounded-[26px]"
    >
      <div
        ref={shell}
        data-grown={grown ? "1" : "0"}
        style={{ height: grown && panelHeight > 0 ? panelHeight : COMPOSER_TWO_ROW_HEIGHT }}
        className="flex w-full items-end overflow-hidden transition-[height] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
      >
        <div className="w-full">
          <DictationDune
            look="dots"
            words={words}
            beforeWords={beforeWords}
            afterWords={afterWords}
            listening={!hearing}
            processing={hearing}
            level={level}
            placeholder="Go ahead…"
            listeningLabel={hosted ? "Live transcription" : "Go ahead…"}
            processingLabel={cleaning || hosted ? "Tidying" : "Writing"}
            ariaLabel={hosted ? "Live cloud dictation" : "Local dictation"}
            showButton={false}
            footerInset={DICTATION_FOOTER_INSET}
            fill
            color={tokens.color}
            moundColor="var(--hub)"
            glyphColor="color-mix(in oklch, var(--foreground) 76%, var(--hub))"
            muted={tokens.muted}
            surface="transparent"
            border="transparent"
            buttonColor={tokens.buttonColor}
            font={tokens.font}
            footer={
              <div
                className={cn(
                  "pointer-events-none absolute inset-0 z-[4] flex items-end justify-between",
                  COMPOSER_CONTROLS_PAD,
                )}
              >
                <button
                  type="button"
                  aria-label="Cancel"
                  onClick={here(onCancel)}
                  className={cn(ROUND, "pointer-events-auto text-muted-foreground hover:bg-accent")}
                >
                  <XIcon className="size-5" />
                </button>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label="Stop"
                    data-setup-anchor={stopGuideAnchor}
                    disabled={hearing}
                    onClick={here(onStop)}
                    className={cn(
                      ROUND,
                      "pointer-events-auto text-foreground hover:bg-accent disabled:opacity-50",
                    )}
                  >
                    <SquareIcon className="size-3.5 fill-current" />
                  </button>
                  {end ?? (
                    <button
                      type="button"
                      aria-label="Send"
                      disabled={hearing}
                      onClick={here(onSend)}
                      className={cn(
                        ROUND,
                        "pointer-events-auto bg-(--hub) text-primary-foreground disabled:opacity-50",
                      )}
                    >
                      <ArrowUpIcon className="size-5" />
                    </button>
                  )}
                </div>
              </div>
            }
          />
        </div>
      </div>
    </div>
  )
}
