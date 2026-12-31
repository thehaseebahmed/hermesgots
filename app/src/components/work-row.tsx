/**
 * One stretch of a reply's work: the thinking and calls between the bot's words, as one block. It
 * stays open while the bot works and folds to one line once words come, its steps folding away
 * rather than vanishing, unless you opened or closed it yourself. Open, every step shows what it
 * did in one tap: a thought in its own words, a command with what ran and what came back, an edit
 * as its diff.
 */
import {
  BookOpenIcon,
  BrainIcon,
  ChevronRightIcon,
  FilePenLineIcon,
  FileTextIcon,
  GlobeIcon,
  Maximize2Icon,
  SearchIcon,
  SquareIcon,
  SquareTerminalIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react"
import { memo, useEffect, useState } from "react"

import { Spinner } from "@/components/ui/spinner"
import type { DiffLine, Step, StepKind } from "@/chat-next/rows"
import { exitOf, linesOf } from "@/chat-next/steps"
import { equal } from "@/lib/equal"
import { fileNameOf } from "@/lib/media-kind"
import { EXIT_MS, reducedMotion } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { useOpenCall } from "./call-panel"
import { Markdown } from "./markdown"
import { PageSheet } from "./page-frame"
import { Presence } from "./presence"
import { StepNotes } from "./step-notes"
import { LineDiff } from "./work-marks"

/** While it works, the block shows this many of its latest steps, with the rest a tap above. */
const LATEST = 4
/** A command's card shows this many of its last lines of output; the rest opens with it whole. */
const PEEK = 5
/** A folded run lists this many files and searches before "and N more". */
const ITEMS = 8

const ICON: Record<StepKind, LucideIcon> = {
  thought: BrainIcon,
  command: SquareTerminalIcon,
  edit: FilePenLineIcon,
  read: FileTextIcon,
  search: SearchIcon,
  web: GlobeIcon,
  other: WrenchIcon,
}

const steps = (n: number) => `${n} ${n === 1 ? "step" : "steps"}`

interface WorkRowProps {
  /** Done, how long it worked ("Worked for 48s") or what it did; at work, what it is doing. */
  title: string
  /** The folded line under the title: how many steps it took and how many failed. */
  sub?: string
  /** The lines its edits added and removed, beside the title once it is done. */
  added?: number
  removed?: number
  steps: Step[]
  done?: boolean
  stopped?: boolean
  /** Open when it first draws, as a story shows it. Work under way always opens. */
  defaultOpen?: boolean
  /** The steps alone, under a title the page already carries: the activity rail's own body. */
  bare?: boolean
  /**
   * The chat is still being brought up to date as it opens: a row its read finds over snaps to its
   * place rather than folding on screen, since nothing happened while the reader watched.
   */
  still?: boolean
  /** Your own tap opens or folds it, told before it moves. Keep it the same function. */
  onToggle?: (open: boolean) => void
}

function sameWorkRow(a: WorkRowProps, b: WorkRowProps) {
  return (
    a.title === b.title &&
    a.sub === b.sub &&
    a.added === b.added &&
    a.removed === b.removed &&
    a.done === b.done &&
    a.stopped === b.stopped &&
    a.defaultOpen === b.defaultOpen &&
    a.bare === b.bare &&
    a.still === b.still &&
    a.onToggle === b.onToggle &&
    (a.steps === b.steps || (a.steps.length === b.steps.length && equal(a.steps, b.steps)))
  )
}

export const WorkRow = memo(function WorkRow({
  title,
  sub,
  added,
  removed,
  steps: all,
  done,
  stopped,
  defaultOpen,
  bare,
  still,
  onToggle,
}: WorkRowProps) {
  // Your own tap wins; until then it is open while at work and folds once the work is over.
  const [chosen, setChosen] = useState<boolean>()
  // A tap is the reader's own: it folds on screen even while the chat is still being brought up to
  // date, which only stills the changes its read makes.
  const quiet = still && chosen === undefined
  const open = chosen ?? (!!defaultOpen || !done)
  // The steps stay mounted through the fold (`.work-fold` clears them over the leave time), so the
  // panel folds shut instead of its contents vanishing in one frame.
  const [wasOpen, setWasOpen] = useState(open)
  const [folding, setFolding] = useState(false)
  if (wasOpen !== open) {
    setWasOpen(open)
    setFolding(wasOpen && !open && !quiet)
  }
  useEffect(() => {
    if (!folding) return
    const timer = window.setTimeout(() => setFolding(false), reducedMotion() ? 0 : EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [folding])
  const [earlier, setEarlier] = useState(false)
  const n = all.length
  // While the panel folds, its steps stay as they were, so nothing joins or leaves the list mid-fold.
  const hiddenNow = !done && !earlier && n > LATEST ? n - LATEST : 0
  const [frozenHidden, setFrozenHidden] = useState(hiddenNow)
  // A render that closes the panel has not frozen the value yet: keep the one the open row showed.
  if (!folding && wasOpen === open && frozenHidden !== hiddenNow) setFrozenHidden(hiddenNow)
  const hidden = folding ? frozenHidden : hiddenNow
  const latest = all.at(-1)
  // The activity rail names the stretch itself ("Worked for 3s - 5 steps") and wants only the steps.
  if (bare)
    return (
      <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
        {all.map((step, i) => (
          <StepItem key={i} step={step} first={i === 0} last={i === all.length - 1} />
        ))}
      </ol>
    )
  // At work, name the call still running in the continuous; a later call in a batch may have ended
  // first, and its past-tense words must not stand in for the call at work.
  const atWork = all.findLast((step) => step.running)
  const line = stopped
    ? `You stopped it after ${steps(n)}`
    : !done
      ? (atWork?.t ?? (latest?.kind === "thought" ? "Thinking…" : (latest?.t ?? "Starting")))
      : sub
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          onToggle?.(!open)
          setChosen(!open)
        }}
        className="-mx-2 flex min-h-12 items-center gap-3 rounded-xl px-2 text-left hover:bg-accent/60"
      >
        <span aria-hidden className="ml-1.5 flex size-7 shrink-0 items-center justify-center">
          <HeadMark done={!!done} stopped={!!stopped} last={latest} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-snug font-semibold">{title}</span>
          {line && (
            <span className="block truncate text-[13px] leading-snug text-muted-foreground">
              {line}
            </span>
          )}
        </span>
        {done && (added || removed) ? (
          <LineDiff add={added ?? 0} rem={removed ?? 0} className="shrink-0" />
        ) : null}
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
      </button>
      {n > 0 && (
        <div
          data-slot="work-fold"
          data-open={open ? "true" : "false"}
          data-still={quiet ? "" : undefined}
          inert={open ? undefined : true}
          className="work-fold"
        >
          <div className="work-fold-inner">
            {(open || folding) && (
              <div className="flex flex-col gap-3.5 pt-2.5 pl-1.5">
                {hidden > 0 && (
                  <button
                    type="button"
                    onClick={() => setEarlier(true)}
                    className="-my-2 ml-8 h-11 self-start rounded-full px-2 text-[13px] font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
                  >
                    Show {steps(hidden).replace("step", "earlier step")}
                  </button>
                )}
                <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
                  {all.slice(hidden).map((step, i) => (
                    <StepItem
                      key={hidden + i}
                      step={step}
                      first={i === 0}
                      last={hidden + i === n - 1}
                    />
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}, sameWorkRow)

/** The mark beside the block's title: a spinner at work, a square once stopped, else the mark of
 * its last step, so the folded block ends the way the open rail does. */
function HeadMark({ done, stopped, last }: { done: boolean; stopped: boolean; last?: Step }) {
  if (stopped) return <SquareIcon className="size-4 text-muted-foreground" />
  if (!done) return <Spinner className="text-(--hub)" />
  return last ? <Mark step={{ ...last, running: false }} /> : null
}

/**
 * Where a step sits on the rail: its mark, centred on the step beside it, and the line that joins it
 * to the steps above and below, through the gap between them.
 */
function StepItem({ step, first, last }: { step: Step; first: boolean; last: boolean }) {
  return (
    <li className="relative flex min-w-0 items-center gap-3">
      {!(first && last) && (
        <span
          aria-hidden
          className={cn(
            "absolute left-[13px] w-0.5 bg-border",
            first ? "top-1/2" : "-top-[7px]",
            last ? "bottom-1/2" : "-bottom-[7px]",
          )}
        />
      )}
      <span
        aria-hidden
        className="relative flex size-7 shrink-0 items-center justify-center rounded-lg bg-background"
      >
        <Mark step={step} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <StepBody step={step} />
      </div>
    </li>
  )
}

/** Each step's mark is a 28px tile with its kind's 16px icon, the app's icon size: a brain for a
 * thought, a terminal on dark for a command (red once it fails), a pen on green for an edit, an open
 * book for a skill read, a quiet round one for a read or a search. The step at work pulses in the hub's green. */
function Mark({ step }: { step: Step }) {
  const Icon = step.skill ? BookOpenIcon : ICON[step.kind]
  const tone = step.running
    ? "rounded-lg bg-(--hub) text-white animate-pulse motion-reduce:animate-none"
    : step.failed
      ? "rounded-lg bg-destructive-ink text-white"
      : step.kind === "thought"
        ? "rounded-full bg-thought/15 text-thought"
        : step.kind === "command"
          ? "rounded-lg bg-terminal text-terminal-foreground ring-1 ring-border"
          : step.kind === "edit"
            ? "rounded-lg bg-success-ink text-white"
            : "rounded-full bg-muted text-muted-foreground"
  return (
    <span className={cn("flex size-7 items-center justify-center", tone)}>
      <Icon className="size-4" strokeWidth={2.25} />
    </span>
  )
}

function StepBody({ step }: { step: Step }) {
  switch (step.kind) {
    case "thought":
      return <Thought text={step.t} />
    case "command":
      return <Command step={step} />
    case "edit":
      return <Edit step={step} />
    default:
      if (step.skill) return <SkillRead step={step} skill={step.skill} />
      return (
        <>
          {/* One line: what it did in bold, then what it did it on. */}
          <span
            title={step.input ? `${step.t} ${step.input}` : step.t}
            className="truncate text-sm leading-[22px]"
          >
            <span className="font-semibold">{step.t}</span>
            {!step.items?.length && step.input && (
              <span className="font-mono text-[13px] text-muted-foreground"> {step.input}</span>
            )}
          </span>
          {step.items?.length ? <Items items={step.items} /> : null}
          <StepNotes step={step} />
        </>
      )
  }
}

/** A thought, in the bot's own words: violet italics, three lines, then the rest a tap away. */
function Thought({ text }: { text: string }) {
  const [all, setAll] = useState(false)
  const long = text.length > 240 || text.split("\n").length > 3
  return (
    <>
      <p
        className={cn(
          "m-0 text-[15px] leading-normal break-words whitespace-pre-wrap text-thought italic",
          long && !all && "line-clamp-3",
        )}
      >
        {text}
      </p>
      {long && <MoreButton onClick={() => setAll(!all)}>{all ? "Less" : "More"}</MoreButton>}
    </>
  )
}

/**
 * A dark card of a set height: the command's first line in bold, how many more lines it runs to,
 * then the last lines it printed, so a long command or a long output never makes a tall block. One
 * tap opens it whole beside the chat; where no screen holds that panel, the card opens in place.
 */
function Command({ step }: { step: Step }) {
  const open = useOpenCall()
  const [whole, setWhole] = useState(false)
  const out = step.output ?? []
  const exit = exitOf(step)
  const lines = linesOf(step.input ?? "")
  const more = Math.max(lines.length - 1, 0)
  const shown = whole ? out : out.slice(-PEEK)
  const earlier = out.length - shown.length
  return (
    <>
      <button
        type="button"
        aria-label="Show the whole command"
        aria-haspopup={open ? "dialog" : undefined}
        aria-expanded={open ? undefined : whole}
        onClick={() => (open ? open(step) : setWhole(!whole))}
        className="block w-full min-w-0 overflow-hidden rounded-xl bg-terminal text-left text-terminal-foreground outline-none hover:bg-terminal/90 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-h-11 min-w-0 items-center gap-2 px-3 py-2.5">
          <span
            className={cn(
              "min-w-0 flex-1 font-mono text-[13px] leading-5 font-semibold",
              whole ? "break-words whitespace-pre-wrap" : "truncate",
            )}
          >
            {lines.length > 0 ? (
              <>
                <span aria-hidden className="text-terminal-prompt">
                  ${" "}
                </span>
                {whole ? lines.join("\n") : lines[0]}
              </>
            ) : (
              step.t
            )}
          </span>
          {more > 0 && !whole && (
            <span className="shrink-0 text-xs whitespace-nowrap text-terminal-muted">
              +{more} {more === 1 ? "line" : "lines"}
            </span>
          )}
          {exit && (
            <span className="shrink-0 rounded-full bg-destructive/30 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-terminal-foreground">
              {exit}
            </span>
          )}
          {open && <Maximize2Icon aria-hidden className="size-3.5 shrink-0 text-terminal-muted" />}
        </span>
        {out.length > 0 && (
          <span className="block border-t border-terminal-muted/20 px-3 pt-2 pb-2.5 font-mono text-xs leading-5">
            {earlier > 0 && (
              <span className="block text-terminal-muted">
                {earlier} earlier {earlier === 1 ? "line" : "lines"}
              </span>
            )}
            {shown.map((text, i) => (
              <span
                key={i}
                className={cn(
                  "block opacity-85",
                  whole ? "break-words whitespace-pre-wrap" : "truncate",
                )}
              >
                {text || " "}
              </span>
            ))}
          </span>
        )}
      </button>
      <StepNotes step={step} expanded={whole} />
    </>
  )
}

const LINE: Record<DiffLine["k"], string> = {
  add: "bg-success/12 text-success-ink",
  del: "bg-destructive/10 text-destructive-ink",
  ctx: "text-muted-foreground",
  gap: "text-muted-foreground",
}
const SIGN: Record<DiffLine["k"], string> = { add: "+", del: "−", ctx: " ", gap: "⋯" }

/** A card: the file and the lines it changed, then its diff with each line's number in the file. */
function Edit({ step }: { step: Step }) {
  const diff = step.diff ?? []
  return (
    <>
      <div className="overflow-hidden rounded-xl ring-1 ring-border">
        <div
          className={cn(
            "flex min-w-0 items-center gap-2 px-3 py-2",
            diff.length > 0 && "border-b border-border",
          )}
        >
          <Mono className="min-w-0 flex-1">{step.input ? fileNameOf(step.input) : step.t}</Mono>
          {step.added !== undefined && (
            <LineDiff add={step.added} rem={step.removed ?? 0} className="shrink-0" />
          )}
        </div>
        {diff.length > 0 && <DiffLines lines={diff} className="max-h-72 overflow-y-auto" />}
      </div>
      <StepNotes step={step} />
    </>
  )
}

/** A diff's lines, each with its number in the file where the diff gave one. */
export function DiffLines({ lines, className }: { lines: DiffLine[]; className?: string }) {
  const numbered = lines.some((line) => line.n !== undefined)
  return (
    <div
      role="group"
      aria-label="Changes"
      tabIndex={0}
      className={cn("py-2 font-mono text-xs leading-5", className)}
    >
      {lines.map((line, i) => (
        <span key={i} className={cn("flex gap-2.5 px-2.5", LINE[line.k])}>
          {numbered && (
            <span
              aria-hidden
              className="w-7 shrink-0 text-right text-muted-foreground/70 select-none"
            >
              {line.n ?? ""}
            </span>
          )}
          <span aria-hidden className="w-2 shrink-0 select-none">
            {SIGN[line.k]}
          </span>
          <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">
            {line.k === "gap" ? "" : line.t || " "}
          </span>
        </span>
      ))}
    </div>
  )
}

/**
 * A skill the bot read: one line, the skill's name a button that opens its text. Until the app's
 * previewer lands here it opens in a sheet, drawn as markdown.
 */
function SkillRead({ step, skill }: { step: Step; skill: NonNullable<Step["skill"]> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <span className="flex min-w-0 items-center gap-1.5 text-sm leading-[22px]">
        <span className="shrink-0 font-semibold">
          {step.running ? "Reading skill" : "Read skill"}
        </span>
        {skill.text ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="-my-3 min-h-11 min-w-0 truncate rounded-full px-1.5 font-mono text-[13px] text-info-ink underline-offset-2 hover:underline"
          >
            {skill.name}
          </button>
        ) : (
          <span className="min-w-0 truncate font-mono text-[13px] text-muted-foreground">
            {skill.name}
          </span>
        )}
      </span>
      <StepNotes step={step} />
      <Presence>
        {open && skill.text && (
          <PageSheet title={skill.name} sub="Skill" onClose={() => setOpen(false)}>
            <Markdown text={skill.text} className="pb-2 text-[15px]" />
            {skill.cut && (
              <p className="pb-2 text-xs text-muted-foreground">The skill goes on past here.</p>
            )}
          </PageSheet>
        )}
      </Presence>
    </>
  )
}

/** A folded run's files and searches, wrapped, the rest counted. */
function Items({ items }: { items: string[] }) {
  const more = items.length - ITEMS
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-xs text-muted-foreground">
      {items.slice(0, ITEMS).map((item, i) => (
        <span key={i} className="break-all">
          {item}
        </span>
      ))}
      {more > 0 && <span>and {more} more</span>}
    </span>
  )
}

function MoreButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-my-2 -ml-2 h-11 self-start rounded-full px-2 text-xs font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
    >
      {children}
    </button>
  )
}

function Mono({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cn("font-mono text-[13px] break-words", className)}>{children}</span>
}
