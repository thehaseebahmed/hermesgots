/**
 * The marks of an automation's steps, and the words under their titles. A bot asked something is its
 * own coin, as everywhere in the app. A tool, code and the ways of choosing are a rounded tile each,
 * so what thinks and what doesn't never look alike. In a run the mark says how the step stands.
 */
import {
  BracesIcon,
  CalendarClockIcon,
  CheckIcon,
  HandIcon,
  ListOrderedIcon,
  RepeatIcon,
  SplitIcon,
  WrenchIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"

import {
  TEST_OPS,
  takesRight,
  type Automation,
  type Input,
  type RunStep,
  type Step,
  type StepKind,
  type Test,
  type When,
} from "@/lib/automation-plan"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"

// oxlint-disable-next-line react/only-export-components
export const KIND_ICON: Record<Exclude<StepKind, "ask">, LucideIcon> = {
  tool: WrenchIcon,
  code: BracesIcon,
  if: SplitIcon,
  each: ListOrderedIcon,
  repeat: RepeatIcon,
}

// oxlint-disable-next-line react/only-export-components
export const WHEN_ICON: Record<When["kind"], LucideIcon> = {
  hand: HandIcon,
  clock: CalendarClockIcon,
}

const TILE: Record<Exclude<StepKind, "ask">, string> = {
  tool: "bg-muted text-foreground",
  code: "bg-terminal text-terminal-foreground",
  if: "bg-info/12 text-info",
  each: "bg-info/12 text-info",
  repeat: "bg-info/12 text-info",
}

/** A bot by its id; a bot this device doesn't know wears the first coin under its id. */
// oxlint-disable-next-line react/only-export-components
export const botOf = (bots: Bot[], id: string): Bot =>
  bots.find((b) => b.id === id) ?? { ...bots[0], id, name: id }

const inputWords = (a: Automation, input?: Input) => {
  if (!input) return "…"
  if (input.from === "value") return `“${String(input.value ?? "")}”`
  const from =
    input.from === "item" ? "the item" : (a.steps.find((s) => s.id === input.step)?.title ?? "…")
  return input.field ? `${from} › ${input.field}` : from
}

const testWords = (a: Automation, { left, op, right }: Test) =>
  [inputWords(a, left), TEST_OPS[op], takesRight(op) && inputWords(a, right)]
    .filter(Boolean)
    .join(" ")

/** The words under a step's title: what it runs, asks or checks. */
// oxlint-disable-next-line react/only-export-components
export function subOf(a: Automation, step: Step, bots: Bot[]): string {
  switch (step.kind) {
    case "tool":
      return [
        step.tool !== step.title && step.tool,
        step.server ?? "Built-in",
        step.bot && botOf(bots, step.bot).name,
      ]
        .filter(Boolean)
        .join(" · ")
    case "ask":
      return step.bot ? botOf(bots, step.bot).name : "A bot"
    case "code":
      return "JavaScript"
    case "if":
      return testWords(a, step.test)
    case "each":
      return `Each of ${inputWords(a, step.list)}`
    case "repeat":
      return `Until ${testWords(a, step.test)}`
  }
}

/** A step's tile, or its bot's coin, with how it stands in a run at the corner. */
export function StepMark({
  step,
  bots,
  state,
  size = 40,
}: {
  step: Step
  bots: Bot[]
  state?: RunStep["state"]
  size?: number
}) {
  const Icon = step.kind === "ask" ? null : KIND_ICON[step.kind]
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {step.kind === "ask" || !Icon ? (
        <CoinFace
          coin={botOf(bots, step.kind === "ask" ? step.bot : "")}
          size={size}
          state={state === "running" ? "busy" : state === "failed" ? "failed" : "idle"}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            "inline-flex size-full items-center justify-center rounded-[30%]",
            TILE[step.kind],
            state === "running" && "motion-safe:animate-pulse",
          )}
        >
          <Icon style={{ width: size * 0.45, height: size * 0.45 }} />
        </span>
      )}
      <RunBadge state={state} />
    </span>
  )
}

/** Done or failed, at a mark's corner. At work, the mark itself moves. */
function RunBadge({ state }: { state?: RunStep["state"] }) {
  if (!state || state === "running") return null
  const Icon = state === "done" ? CheckIcon : XIcon
  return (
    <span
      role="img"
      aria-label={state === "done" ? "Done" : "Failed"}
      className={cn(
        "absolute -right-1 -bottom-1 inline-flex size-[18px] items-center justify-center rounded-full text-background ring-2 ring-background",
        state === "done" ? "bg-success" : "bg-destructive",
      )}
    >
      <Icon aria-hidden className="size-3" strokeWidth={3} />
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
