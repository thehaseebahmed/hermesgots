/**
 * The marks of an automation's steps. A bot is its own coin, as everywhere in the app. A script, a
 * question for you and something sent on are a rounded tile each, so what thinks and what doesn't
 * never look alike. In a run the mark says how the step stands.
 */
import {
  CalendarClockIcon,
  CheckIcon,
  HandIcon,
  RotateCcwIcon,
  SendIcon,
  TerminalIcon,
  UserIcon,
  WorkflowIcon,
  XIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import type { Automation, Step, StepKind, StepRun, When, WhenKind } from "./automation-data"
import { CoinFace } from "./coin-face"

// oxlint-disable-next-line react/only-export-components
export const KIND_ICON: Record<Exclude<StepKind, "bot">, LucideIcon> = {
  script: TerminalIcon,
  you: UserIcon,
  send: SendIcon,
}

// oxlint-disable-next-line react/only-export-components
export const WHEN_ICON: Record<WhenKind, LucideIcon> = {
  event: ZapIcon,
  clock: CalendarClockIcon,
  after: WorkflowIcon,
  hand: HandIcon,
}

const TILE: Record<Exclude<StepKind, "bot">, string> = {
  script: "bg-terminal text-terminal-foreground",
  you: "bg-info/12 text-info",
  send: "bg-muted text-foreground",
}

/** A step's tile, or its bot's coin, with how it stands in a run at the corner. */
export function StepMark({
  step,
  bots,
  run,
  size = 40,
}: {
  step: Step
  bots: Bot[]
  run?: StepRun
  size?: number
}) {
  const Icon = step.kind === "bot" ? null : KIND_ICON[step.kind]
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {Icon ? (
        <span
          aria-hidden
          className={cn(
            "inline-flex size-full items-center justify-center rounded-[30%]",
            TILE[step.kind as Exclude<StepKind, "bot">],
            run?.is === "now" && "motion-safe:animate-pulse",
          )}
        >
          <Icon style={{ width: size * 0.45, height: size * 0.45 }} />
        </span>
      ) : (
        <CoinFace
          coin={bots.find((b) => b.id === step.who) ?? bots[0]}
          size={size}
          state={run?.is === "now" ? "busy" : run?.is === "failed" ? "failed" : "idle"}
        />
      )}
      <RunBadge run={run} back={Boolean(step.paths.find((p) => p.id === run?.went)?.times)} />
    </span>
  )
}

/** Done, sent back, failed or waiting on you, at a mark's corner. At work, the mark itself moves. */
function RunBadge({ run, back }: { run?: StepRun; back: boolean }) {
  if (!run || run.is === "now") return null
  const Icon =
    run.is === "done" ? (back ? RotateCcwIcon : CheckIcon) : run.is === "failed" ? XIcon : null
  return (
    <span
      role="img"
      aria-label={
        run.is === "done"
          ? back
            ? "Sent back"
            : "Done"
          : run.is === "failed"
            ? "Failed"
            : "Waits on you"
      }
      className={cn(
        "absolute -right-1 -bottom-1 inline-flex size-[18px] items-center justify-center rounded-full text-background ring-2 ring-background",
        run.is === "done"
          ? back
            ? "bg-muted-foreground"
            : "bg-success"
          : run.is === "failed"
            ? "bg-destructive"
            : "bg-info",
      )}
    >
      {Icon && <Icon aria-hidden className="size-3" strokeWidth={3} />}
    </span>
  )
}

export function WhenMark({ when, size = 40 }: { when: When; size?: number }) {
  const Icon = WHEN_ICON[when.kind]
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-foreground text-background"
      style={{ width: size, height: size }}
    >
      <Icon style={{ width: size * 0.45, height: size * 0.45 }} />
    </span>
  )
}

/** An automation at a glance: its marks in a row, joined by a line. */
export function StepTrail({
  automation,
  bots,
  size = 28,
}: {
  automation: Automation
  bots: Bot[]
  size?: number
}) {
  return (
    <span aria-hidden className="flex items-center">
      <WhenMark when={automation.when} size={size} />
      {automation.steps.map((s) => (
        <span key={s.id} className="flex items-center">
          <span className="h-0.5 w-2.5 bg-border" />
          <StepMark step={s} bots={bots} size={size} />
        </span>
      ))}
    </span>
  )
}
