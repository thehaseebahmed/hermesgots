/**
 * The Mac app's hold-to-dictate overlay as drawn, at the foot of a transparent window: the Dune view
 * with the mound and the words as they are heard, or a compact bar with the level and the clock like
 * a hosted take's, then one line saying where the words went. `src/hold/hold-overlay.tsx` drives it;
 * the Dictation board draws it too.
 */
import { ClipboardIcon } from "lucide-react"

import type { LocalTakeStage } from "@/chat-next/local-take"
import { DictationDune } from "@/components/ui/dictation-dune"
import { Spinner } from "@/components/ui/spinner"
import { Elapsed, Meter } from "@/components/take-meter"
import type { HoldLook } from "@/lib/desktop-dictation"
import { DICTATION_FOOTER_INSET } from "@/lib/dune-layout"
import { HOLD_CARD } from "@/lib/hold-frame"
import { useDuneTokens } from "@/lib/dune-tokens"
import { cn } from "@/lib/utils"

/** The bars the compact pill has room for between where the words go and the clock. */
const COMPACT_BARS = 22

export type HoldPhase = "hidden" | "listening" | LocalTakeStage | "outcome"

/** Where a take's words go: the app in front, by its icon (or its initial), or the clipboard. */
export interface HoldTarget {
  name: string
  /** A PNG data URL of the app's icon. */
  icon?: string | null
}

function Destination({ target }: { target?: HoldTarget | null }) {
  if (!target)
    return (
      <ClipboardIcon
        data-slot="hold-destination"
        aria-label="Clipboard"
        className="size-6 shrink-0 text-muted-foreground"
      />
    )
  if (target.icon)
    return (
      <img
        data-slot="hold-destination"
        src={target.icon}
        alt={target.name}
        width={28}
        height={28}
        className="size-7 shrink-0"
      />
    )
  return (
    <span
      data-slot="hold-destination"
      aria-label={target.name}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-muted text-sm font-semibold text-muted-foreground"
    >
      {target.name.slice(0, 1).toUpperCase()}
    </span>
  )
}

/** The overlay as drawn: a card at the foot of a transparent window, or nothing. */
export function HoldOverlayView({
  look,
  phase,
  words = [],
  levels,
  startedAt,
  note,
  target,
  transparency = 0,
  still = false,
}: {
  look: HoldLook
  phase: HoldPhase
  words?: string[]
  levels?: number[]
  startedAt?: number
  /** The one line an outcome or a refusal shows. */
  note?: string
  /** The app the words will be pasted into; none where they'll stay on the clipboard. */
  target?: HoldTarget | null
  /** How much of the app behind shows through the card, 0 to 1; its words stay solid. */
  transparency?: number
  /** A picture of a take, in Settings: no clock runs, which would read as one recording. */
  still?: boolean
}) {
  const tokens = useDuneTokens()
  const shown = phase !== "hidden"
  const hearing = phase === "writing" || phase === "cleaning"
  const level = levels?.length ? Math.min(1, Math.max(...levels.slice(-3))) : undefined
  const status = phase === "cleaning" ? "Tidying" : "Writing"
  const surface = {
    backgroundColor: `color-mix(in oklab, var(--card) ${Math.round((1 - transparency) * 100)}%, transparent)`,
  }
  return (
    <div
      data-slot="hold-overlay"
      data-phase={phase}
      className={cn(
        "pointer-events-none absolute inset-0 flex items-end justify-center p-4 transition-opacity duration-150 motion-reduce:transition-none",
        shown ? "opacity-100" : "opacity-0",
      )}
      style={
        {
          "--hub": "color-mix(in oklch, var(--foreground) 55%, var(--background))",
        } as React.CSSProperties
      }
    >
      {phase === "outcome" ? (
        <div
          role="status"
          data-hold-card
          style={surface}
          className="rounded-full px-4 py-2.5 text-sm font-medium shadow-lg ring-1 ring-border"
        >
          {note}
        </div>
      ) : look === "dune" && shown ? (
        <div
          data-hold-card
          style={{ ...surface, width: HOLD_CARD.dune.width, borderRadius: HOLD_CARD.dune.radius }}
          className={cn(
            "max-w-full overflow-hidden shadow-xl ring-1 ring-border",
            still && "[&_[data-status=timer]]:invisible",
          )}
        >
          <DictationDune
            look="glyphs"
            words={words}
            listening={!hearing}
            processing={hearing}
            level={level}
            placeholder="Go ahead…"
            listeningLabel="Go ahead…"
            processingLabel={status}
            ariaLabel="Dictation"
            showButton={false}
            color={tokens.color}
            moundColor="var(--hub)"
            glyphColor="color-mix(in oklch, var(--foreground) 76%, var(--hub))"
            muted={tokens.muted}
            surface="transparent"
            border="transparent"
            buttonColor={tokens.buttonColor}
            font={tokens.font}
            footerInset={DICTATION_FOOTER_INSET}
            fill
            footer={
              // Where the composer keeps its +, the overlay shows where the words are going.
              <div className="pointer-events-none absolute inset-0 z-[4] flex items-end pb-1 pl-1">
                <span className="inline-flex size-11 items-center justify-center">
                  <Destination target={target} />
                </span>
              </div>
            }
          />
        </div>
      ) : shown ? (
        <div
          data-hold-card
          style={{
            ...surface,
            width: HOLD_CARD.compact.width,
            height: HOLD_CARD.compact.height,
            borderRadius: HOLD_CARD.compact.radius,
          }}
          className="relative flex items-center gap-3 pr-4 pl-3 shadow-lg ring-1 ring-border"
        >
          <Destination target={target} />
          <div
            aria-live="polite"
            className="flex h-6 min-w-0 flex-1 items-center justify-center gap-[3px] overflow-hidden"
          >
            {hearing ? (
              // Centred on the pill, not between the icon and the clock it no longer shows.
              <span
                data-slot="hold-status"
                className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"
              >
                <Spinner className="size-3.5" />
                {status}
              </span>
            ) : (
              <Meter levels={levels} bars={COMPACT_BARS} />
            )}
          </div>
          {startedAt !== undefined && !hearing && <Elapsed since={startedAt} still={still} />}
        </div>
      ) : null}
    </div>
  )
}
