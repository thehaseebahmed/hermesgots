/**
 * One step of the first run, drawn one way (ADR 0197): a step brings its words and its control, and
 * this file owns the band, the frame around the words, the consequence card and the action.
 *
 * `md:overflow-hidden` on the card is what makes the band share its top corners.
 */
import type { ReactNode } from "react"

import { Refusal } from "@/components/banner"
import { Bot } from "@/components/bot"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { RefusalHold } from "@/lib/refusal"
import type { SetupCopy } from "@/lib/setup-copy"
import { cn } from "@/lib/utils"

/** The page the frame stands on, and the band drawn over it. */
function SetupShell({ character, children }: { character?: string; children: ReactNode }) {
  return (
    // A phone gets the frame edge to edge; from `md` up it is a card centred on the app's background,
    // sized to what it holds. `my-auto` centres it without clipping a card taller than the screen.
    <div className="flex h-dvh flex-col overflow-y-auto bg-background md:p-6">
      <div className="flex w-full flex-1 flex-col bg-background md:mx-auto md:my-auto md:max-w-md md:flex-none md:overflow-hidden md:rounded-3xl md:bg-card md:shadow-xl md:ring-1 md:ring-foreground/10">
        {/* The band, drawn entirely in index.css — the masks there are the whole trick, and they read
            better beside the keyframes that move the fields. */}
        <div className="setup-band">
          <div className="setup-venue">
            <i className="setup-field setup-field-a" />
            <i className="setup-field setup-field-b" />
            <i className="setup-field setup-field-c" />
          </div>
          <div className="setup-floor" />
          <div className="setup-spill" />
          <div className="setup-contact" />
          <span className="setup-character">
            <Bot id={character} animate className="size-full" />
          </span>
          <svg className="setup-grain" aria-hidden="true">
            <filter id="setup-grain-noise">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.9"
                numOctaves="4"
                stitchTiles="stitch"
              />
              <feColorMatrix type="saturate" values="0" />
            </filter>
            <rect width="100%" height="100%" filter="url(#setup-grain-noise)" />
          </svg>
        </div>
        {children}
      </div>
    </div>
  )
}

export function SetupStep({
  step,
  of = 4,
  character,
  copy,
  cardBody,
  hold,
  action,
  foot,
  children,
}: {
  /** Where this step is in the flow, 1-based, as the dots announce it. */
  step: number
  of?: number
  /** The bot id the band draws, which is the reader's own. */
  character?: string
  /** Required, so a step cannot be drawn without saying what it does to the reader. */
  copy: SetupCopy
  /** A consequence that is a list rather than a sentence — the leaderboard's sharing notes. */
  cardBody?: ReactNode
  /** A refusal the step holds, said above the headline rather than over its control. */
  hold?: Pick<RefusalHold, "words" | "dismiss">
  action?: { label: string; icon?: ReactNode; disabled?: boolean; onClick: () => void }
  /**
   * The step's own action where one button isn't the whole of it — signing in with either provider —
   * drawn where an action stands, so a step with two choices keeps its foot and its dots.
   */
  foot?: ReactNode
  /** The step's own control, between the consequence card and the action. */
  children?: ReactNode
}) {
  return (
    <SetupShell character={character}>
      <div
        key={copy.title}
        className="setup-step-in flex flex-1 flex-col gap-6 px-4 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] md:px-6 md:pb-8"
      >
        {hold && <Refusal hold={hold} />}

        <div className="space-y-1.5 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{copy.title}</h1>
          <p className="mx-auto max-w-[42ch] text-sm text-pretty text-muted-foreground">
            {copy.support}
          </p>
        </div>

        {copy.card && (
          <div
            data-slot="setup-card"
            className="rounded-2xl bg-muted p-4 text-left ring-1 ring-foreground/10"
          >
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {copy.card.eyebrow}
            </p>
            <p className="mt-1 text-base font-medium">{copy.card.title}</p>
            {(copy.card.body || cardBody) && (
              // A `div`, not a `p`: a step may put a list under the sentence — the leaderboard's notes.
              <div className="mt-1 text-sm text-muted-foreground">
                {copy.card.body}
                {cardBody}
              </div>
            )}
          </div>
        )}

        {children}

        {/* The action takes the foot of a phone's sheet, where a thumb reaches it, and the room above
            it is the pause the step asks for. On a desktop the card is sized to its words, so `mt-auto`
            has nothing to give away. The providers' buttons are sized to their labels rather than the
            sheet, so they are centred here rather than stretched. */}
        <div className="mt-auto flex flex-col items-center gap-3">
          {action && (
            <Button
              size="lg"
              className="h-11 w-full"
              disabled={action.disabled}
              onClick={action.onClick}
            >
              {action.icon}
              {action.label}
            </Button>
          )}
          {foot}
          <StepDots step={step} of={of} />
        </div>
      </div>
    </SetupShell>
  )
}

/** The gate's first paint: the frame, with a loader where the words go. */
export function SetupWaiting({ character }: { character?: string }) {
  return (
    <SetupShell character={character}>
      <div className="flex flex-col items-center pt-10 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <Spinner className="size-6" />
      </div>
    </SetupShell>
  )
}

/** Where in the flow the reader is: the steps passed and the one they are on, in the app's colour. */
function StepDots({ step, of }: { step: number; of: number }) {
  return (
    <ol className="flex justify-center gap-2" aria-label={`Step ${step} of ${of}`}>
      {Array.from({ length: of }, (_, i) => (
        <li
          key={i}
          className={cn(
            "h-1.5 w-6 rounded-full bg-muted transition-colors",
            i < step && "bg-primary",
          )}
        />
      ))}
    </ol>
  )
}
