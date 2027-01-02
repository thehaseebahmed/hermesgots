/**
 * An automation as a list, which is how it is made and watched: the main line from top to bottom, a
 * step's other ways out under it. A phone shows the list alone, and a wider screen puts the map
 * (`automation-canvas.tsx`) beside it.
 */
import { ChevronDownIcon, CornerDownRightIcon, RotateCcwIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import {
  isBack,
  isLoop,
  lineFrom,
  looseOf,
  onwardOf,
  spineOf,
  stepById,
  whenWords,
  type Automation,
  type Path,
  type Run,
  type Step,
} from "@/lib/automation-plan"
import { cn } from "@/lib/utils"
import { AddDot } from "./automation-canvas"
import { StepMark, WhenMark, subOf } from "./automation-marks"
import { RunNote } from "./automation-parts"
import { entriesOf, resultLine, timesWords } from "./automation-runs"
import type { Bot } from "./bots"

interface Shared {
  automation: Automation
  bots: Bot[]
  run?: Run
  /** Each unfinished step's need. */
  needs: Record<string, string>
  picked?: string
  onPick: (id: string) => void
  onAdd: (from: string, path: string | null) => void
  /** Starts a new run after one that failed. */
  onRetry: () => void
  /** The side path that stands open, by its id. */
  open: string
  onOpen: (id: string) => void
}

const RAIL = "absolute left-[21px] w-0.5 -translate-x-1/2"

const went = (run: Run | undefined, from: Step, path: Path) =>
  entriesOf(run?.steps, from.id).some((e) => e.went === path.id)

export function AutomationList({
  opened = "",
  ...given
}: Omit<Shared, "open" | "onOpen"> & { opened?: string }) {
  const [open, onOpen] = useState(opened)
  const shared = { ...given, open, onOpen }
  const { automation: a, run, picked, onPick, onAdd } = given
  const spine = spineOf(a)
  const loose = run ? [] : looseOf(a)
  const clock = a.when.kind === "clock"
  return (
    <div className="flex flex-col px-4 pb-6">
      {run?.error && !run.steps.some((s) => s.state === "failed") && (
        <p className="pb-2 text-sm font-medium text-destructive-ink">{run.error}</p>
      )}
      <Row
        mark={<WhenMark when={a.when} size={42} />}
        title={whenWords(a.when)}
        sub={clock ? "Timer" : "When you tap Try it"}
        picked={picked === "when"}
        onClick={() => onPick("when")}
      />
      <Gap run={run} taken={Boolean(run)} last={!spine.length} onAdd={() => onAdd("when", null)} />
      <Line steps={spine} known={[]} {...shared} />
      {loose.length > 0 && (
        <section className="mt-4 flex flex-col gap-1">
          <h2 className="text-sm font-medium text-warning-ink">Nothing leads here yet</h2>
          {loose.map((s) => (
            <StepRow key={s.id} step={s} {...shared} />
          ))}
        </section>
      )}
    </div>
  )
}

/** Steps in the order they run, each with its other ways out and the + after it. */
function Line({ steps, known, ...shared }: Shared & { steps: Step[]; known: string[] }) {
  const { automation: a, run, onAdd } = shared
  const on = [...known, ...steps.map((s) => s.id)]
  return steps.map((s, i) => {
    const way = onwardOf(s)!
    const taken = went(run, s, way) || (isLoop(s) && entriesOf(run?.steps, way.to ?? "").length > 0)
    // The last step of a side path says where it meets the line it left.
    const joins = i === steps.length - 1 ? stepById(a, way.to) : undefined
    const back = joins && isBack(a, s.id, joins.id)
    return (
      <div key={s.id} className="flex flex-col">
        <StepRow step={s} {...shared} />
        {s.paths
          .filter((p) => p !== way)
          .map((p) => (
            <Way key={p.id} from={s} path={p} last={!way.to} known={on} {...shared} />
          ))}
        {(way.to || !run) && (
          <Gap
            name={way.name}
            joins={joins && `then ${back ? "back to " : ""}${joins.title}`}
            run={run}
            taken={taken}
            last={!way.to || Boolean(joins)}
            onAdd={() => onAdd(s.id, way.id)}
          />
        )}
      </div>
    )
  })
}

function Row({
  mark,
  title,
  sub,
  need,
  end,
  picked,
  faded,
  onClick,
}: {
  mark: ReactNode
  title: string
  sub: string
  /** What it still needs, in the sub's place. */
  need?: string
  end?: ReactNode
  picked?: boolean
  faded?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onClick}
      className={cn(
        "-mx-2 flex min-h-14 items-center gap-3 rounded-2xl px-2 py-1 text-left hover:bg-accent",
        picked && "bg-(--hub-soft)",
        faded && "opacity-50",
      )}
    >
      {mark}
      <span className="min-w-0 flex-1">
        <span className="block truncate leading-tight font-medium">{title}</span>
        <span
          className={cn(
            "block truncate text-sm",
            need ? "text-warning-ink" : "text-muted-foreground",
          )}
        >
          {need ?? sub}
        </span>
      </span>
      {end}
    </button>
  )
}

function StepRow({
  step,
  automation,
  bots,
  run,
  needs,
  picked,
  onPick,
  onRetry,
}: Shared & { step: Step }) {
  const entries = entriesOf(run?.steps, step.id)
  const last = entries.at(-1)
  return (
    <>
      <Row
        mark={<StepMark step={step} bots={bots} state={last?.state} size={42} />}
        title={step.title}
        sub={(last?.state === "done" && resultLine(last.result)) || subOf(automation, step, bots)}
        need={run ? undefined : needs[step.id]}
        picked={picked === step.id}
        faded={Boolean(run) && !last}
        onClick={() => onPick(step.id)}
        end={
          last && (
            <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
              {timesWords(step, entries)}
            </span>
          )
        }
      />
      {last && last.state !== "done" && (
        <RunNote entry={last} onRetry={onRetry} className="mt-1 mb-2 ml-[54px]" />
      )}
    </>
  )
}

/** One of a step's other ways out, as a line that says where it goes and opens in place. */
function Way({
  from,
  path,
  last,
  known,
  ...shared
}: Shared & {
  from: Step
  path: Path
  /** The line ends at this step, so no rail runs past it. */
  last: boolean
  known: string[]
}) {
  const { automation: a, run, needs, open, onOpen, onAdd } = shared
  const to = stepById(a, path.to)
  const id = `${from.id}-${path.id}`
  const back = to && isBack(a, from.id, to.id)
  const steps = lineFrom(a, path.to, known)
  const ran = went(run, from, path) || steps.some((s) => entriesOf(run?.steps, s.id).length)
  if (run && !ran) return null
  // A way with an unfinished step in it stands open, so the step says what it needs.
  const holdsNeed = (at: string | null, seen: string[]): boolean => {
    const step = stepById(a, at)
    if (!step || seen.includes(step.id)) return false
    return Boolean(needs[step.id]) || step.paths.some((p) => holdsNeed(p.to, [...seen, step.id]))
  }
  const shown =
    Boolean(run) || open === id || open.startsWith(`${id}/`) || holdsNeed(path.to, known)
  const then = !to ? "then the end" : `then ${back ? "back to " : ""}${to.title}`
  const where = steps.map((s) => s.title).join(", ") || (to === from ? "no steps yet" : then)
  const Icon = back ? RotateCcwIcon : CornerDownRightIcon
  return (
    <div className="relative flex flex-col">
      {!last && <span aria-hidden className={cn(RAIL, "inset-y-0 bg-border")} />}
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => onOpen(shown ? "" : id)}
        className="ml-[46px] flex min-h-11 items-center gap-2 rounded-2xl px-2 text-left text-[15px] hover:bg-accent"
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{path.name}</span>
          {!(shown && steps.length > 0) && <span className="text-muted-foreground"> {where}</span>}
        </span>
        {!run && (
          <ChevronDownIcon
            aria-hidden
            className={cn("size-4 shrink-0 text-muted-foreground", shown && "rotate-180")}
          />
        )}
      </button>
      {shown && (steps.length > 0 || !run) && (
        <div className="ml-[54px] flex flex-col">
          {!run && (
            <Gap
              label={path.name}
              joins={steps.length ? undefined : then}
              last={!steps.length}
              first
              onAdd={() => onAdd(from.id, path.id)}
            />
          )}
          <Line
            steps={steps}
            known={known}
            {...shared}
            open={open.startsWith(`${id}/`) ? open.slice(id.length + 1) : ""}
            onOpen={(inner) => onOpen(inner ? `${id}/${inner}` : id)}
          />
        </div>
      )}
    </div>
  )
}

/** The line between two steps: the way on by its name, and a + to put a step there. */
function Gap({
  name,
  label = name,
  joins,
  run,
  taken,
  first,
  last,
  onAdd,
}: {
  name?: string
  /** What the + goes after, where the line doesn't show it. */
  label?: string
  /** Where a side path meets the line it left. */
  joins?: string
  run?: Run
  taken?: boolean
  first?: boolean
  last?: boolean
  onAdd: () => void
}) {
  const words = [(!run || taken) && name, joins].filter(Boolean).join(", ")
  return (
    <div className={cn("relative flex items-center gap-3", run ? "min-h-6" : "min-h-11")}>
      {!(first && last) && !(run && joins) && (
        <span
          aria-hidden
          className={cn(
            RAIL,
            first ? "bottom-0 h-1/2" : last ? "top-0 h-1/2" : "inset-y-0",
            taken ? "bg-foreground/60" : "bg-border",
          )}
        />
      )}
      {(!run || !joins) && (
        <span className="flex w-[42px] shrink-0 justify-center">
          {!run && <AddDot label={`Add a step after ${label || "this"}`} onAdd={onAdd} />}
        </span>
      )}
      {words && (
        <span
          className={cn(
            "min-w-0 truncate text-[15px] font-medium text-muted-foreground",
            run && joins && "ml-[54px]",
          )}
        >
          {words}
        </span>
      )}
    </div>
  )
}
