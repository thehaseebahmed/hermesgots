/**
 * What a step can't show, worded once for the steps in a reply's work and for the panel that opens a
 * command whole: why it failed, an output Hermes trimmed, and — only once the command is opened
 * whole, never in its closed step — a result still to come. A failed exit is worded once too, by
 * `exitOf` in steps.ts.
 */
import type { Step } from "@/chat-next/rows"

export function StepNotes({ step, expanded }: { step: Step; expanded?: boolean }) {
  return (
    <>
      {step.failed && step.error && !step.output?.length && (
        <span className="text-xs break-words text-destructive-ink">{step.error}</span>
      )}
      {step.trimmed && (
        <span className="text-xs text-muted-foreground">
          Hermes kept only a summary of this output.
        </span>
      )}
      {expanded && step.partial && (
        <span className="text-xs text-muted-foreground">The rest shows when the reply ends.</span>
      )}
    </>
  )
}
