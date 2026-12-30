/**
 * An automation as a list, which is how it is made and watched: the main line from top to bottom, a
 * step's other ways out under it. A phone shows the list alone, and a wider screen puts the map
 * (`automation-canvas.tsx`) beside it.
 */
import { ChevronDownIcon, CornerDownRightIcon, RotateCcwIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { AddDot } from "./automation-canvas"
import {
  lineFrom,
  looseOf,
  needOf,
  spineOf,
  stepById,
  whoLine,
  type Automation,
  type Path,
  type Run,
  type Step,
} from "./automation-data"
import { StepMark, WhenMark } from "./automation-marks"
import { RunNote } from "./automation-parts"
import type { Bot } from "./bots"
import type { Act } from "./page-frame"

interface Shared {
  automation: Automation
  bots: Bot[]
  run?: Run
  picked?: string
  /** What a stopped step offers. */
  acts?: Act[]
  onPick: (id: string) => void
  onAdd: (from: string, path: string | null) => void
  onAnswer?: (path: Path, words: string) => void
  /** The side path that stands open, by its id. */
  open: string
  onOpen: (id: string) => void
}

const RAIL = "absolute left-[21px] w-0.5 -translate-x-1/2"

export function AutomationList({
  opened = "",
  ...given
}: Omit<Shared, "open" | "onOpen"> & { opened?: string }) {
  const [open, onOpen] = useState(opened)
  const shared = { ...given, open, onOpen }
  const { automation: a, run, picked, onPick, onAdd } = given
  const spine = spineOf(a)
  const loose = run ? [] : looseOf(a)
  return (
    <div className="flex flex-col px-4 pb-6">
      <Row
        mark={<WhenMark when={a.when} size={42} />}
        title={a.when.title}
        sub={a.when.sub}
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
    const way = s.paths.find((p) => !p.times)
    const was = run?.steps[s.id]
    const went = was?.is === "done" ? was.went : undefined
    // The last step of a side path says where it meets the line it left.
    const joins = i === steps.length - 1 ? stepById(a, way?.to ?? null) : undefined
    return (
      <div key={s.id} className="flex flex-col">
        <StepRow step={s} {...shared} />
        {s.paths
          .filter((p) => p !== way && (!run || went === p.id))
          .map((p) => (
            <Way key={p.id} from={s} path={p} last={!way?.to} known={on} {...shared} />
          ))}
        {(way?.to || !run) && (
          <Gap
            name={way?.name}
            joins={joins && `then ${joins.title}`}
            run={run}
            taken={went !== undefined && went === way?.id}
            last={!way?.to || Boolean(joins)}
            onAdd={() => onAdd(s.id, way?.id ?? null)}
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
  picked,
  acts,
  onPick,
  onAnswer,
}: Shared & { step: Step }) {
  const was = run?.steps[step.id]
  return (
    <>
      <Row
        mark={<StepMark step={step} bots={bots} run={was} size={42} />}
        title={step.title}
        sub={(was?.is === "done" && was.said) || whoLine(step, bots)}
        need={run ? undefined : needOf(step)}
        picked={picked === step.id}
        faded={Boolean(run) && !was}
        onClick={() => onPick(step.id)}
        end={
          was && (
            <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
              {was.round && was.is !== "failed" ? `Try ${was.round}` : was.took}
            </span>
          )
        }
      />
      {was && was.is !== "done" && (
        <RunNote
          automation={automation}
          bots={bots}
          step={step}
          run={was}
          acts={acts}
          onAnswer={onAnswer}
          className="mt-1 mb-2 ml-[54px]"
        />
      )}
    </>
  )
}

/**
 * One of a step's other ways out, as a line that says where it goes. A way back opens the step's
 * settings, where its times are; any other opens in place, with a line of its own.
 */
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
  const { automation: a, run, open, onOpen, onPick, onAdd } = shared
  const to = stepById(a, path.to)
  const id = `${from.id}-${path.id}`
  const steps = path.times ? [] : lineFrom(a, path.to, known)
  const shown = !path.times && (Boolean(run) || open === id || open.startsWith(`${id}/`))
  const where = path.times
    ? `back to ${to?.title}${run ? "" : `, ${path.times === 1 ? "once" : `${path.times} times`}`}`
    : steps.map((s) => s.title).join(", ") || (to ? `then ${to.title}` : "then the end")
  const Icon = path.times ? RotateCcwIcon : CornerDownRightIcon
  return (
    <div className="relative flex flex-col">
      {!last && <span aria-hidden className={cn(RAIL, "inset-y-0 bg-border")} />}
      <button
        type="button"
        aria-expanded={path.times ? undefined : shown}
        onClick={() => (path.times ? onPick(from.id) : onOpen(shown ? "" : id))}
        className="ml-[46px] flex min-h-11 items-center gap-2 rounded-2xl px-2 text-left text-[15px] hover:bg-accent"
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{path.name}</span>
          {!(shown && steps.length > 0) && <span className="text-muted-foreground"> {where}</span>}
        </span>
        {!path.times && !run && (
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
              joins={steps.length ? undefined : to ? `then ${to.title}` : "then the end"}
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
