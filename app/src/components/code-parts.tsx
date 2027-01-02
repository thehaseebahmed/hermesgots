/**
 * The pieces of the Code board: the card for a session that needs you, a working session's card with
 * its step ring, a row for one resting, an item of a session's thread, the card that waits in the
 * box's place, and the one list of the work beside the thread.
 */
import {
  CheckIcon,
  ChevronRightIcon,
  CircleIcon,
  CodeXmlIcon,
  ExternalLinkIcon,
  FileArchiveIcon,
  FileAudioIcon,
  FileCodeIcon,
  FileCogIcon,
  FileIcon,
  FileImageIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestIcon,
  MapIcon,
  MessageCircleQuestionIcon,
  PauseIcon,
  PencilIcon,
  ShieldAlertIcon,
  SquareTerminalIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"

import { openLink } from "@/lib/open-link"
import type { BackgroundJob } from "@/lib/live-runs"
import type { PullRequest } from "@/lib/project-board"
import { reasonText } from "@/lib/wait-text"
import {
  SUBAGENT_STATUS,
  changesByFile,
  codeLine,
  fileKindOf,
  prHeading,
  prLine,
  prRows,
  shortPath,
  type FileKind,
  type WorkListHelper,
} from "@/lib/session-work"
import { pageMoving } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { botById, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import type { Device } from "./responsive"
import { Acts, type Act } from "./page-frame"
import { PICKED, usePick } from "./selection"
import {
  doneOf,
  stepOf,
  sumOf,
  type Session,
  type StepKind,
  type ToolRow,
} from "./code-data"
import {
  GREEN_SOFT,
  GREEN_TEXT,
  LineDiff,
  StepRing,
  WorkSpinner,
  toneText,
  type Tone,
} from "./work-marks"
import { CountBadge, UnreadDot } from "./status-marks"

export type { Act }

const WHY_ICON: Record<"approval" | "plan" | "question", LucideIcon> = {
  approval: ShieldAlertIcon,
  plan: MapIcon,
  question: MessageCircleQuestionIcon,
}

type Need = keyof typeof WHY_ICON

const needOf = (s: Session): Need =>
  s.state === "plan" || s.state === "question" ? s.state : "approval"

/** The wait's line in the app's own words, as the Sidebar and the live Code board say it. */
const whyOf = (s: Session, kind: Need) =>
  kind === "approval"
    ? reasonText({ kind: "approval", command: s.cmd })
    : kind === "plan"
      ? reasonText({ kind: "plan" })
      : reasonText({ kind: "question", count: 1 })

/** What each kind of wait shows in its grey box: the command, the plan's first steps, or the question. */
const BOX: Record<Need, (s: Session) => string | undefined> = {
  approval: (s) => s.cmd,
  plan: (s) => {
    const steps = s.plan ?? []
    const first = steps.slice(0, 2).map((p, i) => `${i + 1}. ${p}`)
    return steps.length > 2
      ? [...first, `+ ${steps.length - 2} more steps`].join("\n")
      : first.join("\n")
  },
  question: (s) => s.question,
}

/** A session that waits on you, with what it wants in a grey box and the moves that answer it. */
export function NeedCard({
  session,
  face,
  acts,
  onOpen,
  pickKey,
}: {
  session: Session
  face?: boolean
  acts: Act[]
  onOpen?: () => void
  pickKey?: string
}) {
  const s = session
  const kind = needOf(s)
  const why = whyOf(s, kind)
  const Icon = WHY_ICON[kind]
  return (
    <NeedView
      why={why}
      icon={Icon}
      title={s.title}
      where={codeLine(s.project, s.branch)}
      box={BOX[kind](s)}
      mono={kind === "approval"}
      face={face ? botById(s.who) : undefined}
      acts={acts}
      onOpen={onOpen}
      pickKey={pickKey}
    />
  )
}

/** The Needs you card itself: why it waits, the session and where it runs, the grey box, its moves. */
export function NeedView({
  tone = "info",
  why,
  icon: Icon,
  title,
  where,
  box,
  mono,
  face,
  unread,
  acts,
  onOpen,
  pickKey,
}: {
  /** `danger` where something failed; a prompt keeps the blue. */
  tone?: "info" | "danger"
  why: string
  icon: LucideIcon
  title: string
  /** The project and worktree, in the code face. */
  where: string
  box?: string
  /** Draw the box in the code face, as a command is. */
  mono?: boolean
  face?: Bot
  unread?: boolean
  acts: Act[]
  onOpen?: () => void
  /** Its key in the selection drawn above it: a hold picks the card. */
  pickKey?: string
}) {
  const pick = usePick(pickKey ?? "", onOpen)
  const pickable = pickKey !== undefined
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-3xl bg-card p-4 ring-[1.5px]",
        tone === "danger" ? "ring-destructive/40" : "ring-info/40",
        pickable && pick.picked && PICKED,
      )}
    >
      <button
        type="button"
        {...(pickable ? pick.props : { onClick: onOpen })}
        className="-m-2 flex items-start gap-3 rounded-2xl p-2 text-left"
      >
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "flex items-center gap-1.5 text-[13px] font-semibold",
              tone === "danger" ? "text-destructive-ink" : "text-info-ink",
            )}
          >
            <Icon aria-hidden className="size-4" />
            {why}
          </span>
          <span className="mt-1 flex items-center gap-1.5 font-semibold">
            <span className="truncate">{title}</span>
            {unread && <UnreadDot />}
          </span>
          <span className="block truncate font-mono text-xs text-muted-foreground">{where}</span>
        </span>
        {face && <CoinFace coin={face} size={28} label={face.name} />}
      </button>
      {box && (
        <p
          className={cn(
            "rounded-2xl bg-muted px-3 py-2.5 text-sm whitespace-pre-line",
            mono && "font-mono text-[13px]",
          )}
        >
          {box}
        </p>
      )}
      <Acts acts={acts} />
    </div>
  )
}

/** A working session from the demo data, drawn as its row. */
export function WorkingCard({
  session,
  face,
  fresh,
  onOpen,
  pickKey,
}: {
  session: Session
  face?: boolean
  fresh?: boolean
  onOpen?: () => void
  pickKey?: string
}) {
  const s = session
  const [add, rem] = sumOf(s)
  return (
    <WorkingRow
      title={s.title}
      project={s.project}
      step={stepOf(s)}
      steps={{ done: doneOf(s), total: s.todos.length }}
      helpers={s.helpers.length}
      add={add}
      rem={rem}
      when={s.when}
      unread={s.unread}
      face={face ? botById(s.who) : undefined}
      fresh={fresh}
      onOpen={onOpen}
      pickKey={pickKey}
    />
  )
}

/**
 * A working session's picture in a list that mixes bots: the bot's coin with the spinner in its
 * corner until a to-do list is read. Then the two trade places (`.work-mark` in `src/index.css`):
 * the spinner grows into the step ring as the coin shrinks into the corner it left.
 */
function WorkMark({ bot, steps }: { bot: Bot; steps?: { done: number; total: number } }) {
  const ring = Boolean(steps?.total)
  // A mark that mounts already holding its steps has no trade to play: only one that starts on its
  // coin does. Returning from a session keeps the ring, so its fade does not replay.
  const [startedWithRing] = useState(ring)
  const traded = ring && !startedWithRing
  return (
    <span
      data-work-mark={ring ? "ring" : "coin"}
      data-work-trade={traded ? "ring" : undefined}
      className="work-mark relative block size-11"
    >
      <span data-work-part="loader" className="absolute inset-0 rounded-full">
        <WorkSpinner className="absolute inset-0 m-auto size-9" />
        {ring && steps && (
          <span data-work-part="ring" className="absolute inset-0">
            <StepRing done={steps.done} total={steps.total} size={44} />
          </span>
        )}
      </span>
      <span data-work-part="coin" className="absolute inset-0 rounded-full">
        <CoinFace coin={bot} size={44} />
      </span>
    </span>
  )
}

/**
 * A working session as a two-line thread row, so the Working band reads like the rest of the bot's
 * lists: its step ring where a thread's picture stands (a spinner in a code tile until a to-do list
 * is read) with a blue count of its sub-agents on it, the title with the time on the right, then
 * one line naming the project and the step it is on, with the lines changed and the unread dot on
 * the right.
 */
export function WorkingRow({
  title,
  project,
  step,
  steps,
  helpers = 0,
  add = 0,
  rem = 0,
  when,
  face,
  bot,
  fresh,
  unread,
  onOpen,
  pickKey,
}: {
  title: string
  project: string
  step: string
  steps?: { done: number; total: number }
  helpers?: number
  add?: number
  rem?: number
  /** The last time it moved, in a thread row's words: "14:24", "Yesterday". */
  when?: string
  face?: Bot
  /** Whose session it is, in a list that mixes every bot's: its coin shares the picture's place. */
  bot?: Bot
  fresh?: boolean
  unread?: boolean
  onOpen?: () => void
  /** Its key in the selection drawn above it: a hold picks the row. */
  pickKey?: string
}) {
  const pick = usePick(pickKey ?? "", onOpen)
  const pickable = pickKey !== undefined
  const line = codeLine(project, step)
  const label = `${bot ? `${bot.name}’s ` : ""}Coding session, ${title}. ${line}.${steps?.total ? ` ${steps.done} of ${steps.total} steps done.` : ""}${helpers ? ` ${helpers} ${helpers === 1 ? "sub-agent" : "sub-agents"}.` : ""}${unread ? " Unread." : ""}${bot && pickable ? " Hold to select." : ""}`
  return (
    <button
      type="button"
      aria-label={label}
      data-sound={bot && pick.selecting ? "check" : undefined}
      {...(pickable ? pick.props : { onClick: onOpen })}
      className={cn(
        "flex min-h-16 items-center gap-3 rounded-[18px] px-2 py-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        bot ? "w-full" : "-mx-2",
        fresh && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2",
        pickable && pick.picked && PICKED,
      )}
    >
      <span aria-hidden className="relative shrink-0">
        {bot ? (
          <WorkMark bot={bot} steps={steps} />
        ) : steps?.total ? (
          <StepRing done={steps.done} total={steps.total} size={44} />
        ) : (
          <span className="relative inline-flex size-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <CodeXmlIcon className="size-5" />
            <span className="absolute -right-1 -bottom-1 inline-flex size-5 items-center justify-center rounded-full bg-background ring-2 ring-background">
              <WorkSpinner className="size-4" />
            </span>
          </span>
        )}
        <CountBadge count={helpers} className="absolute -top-1 -right-1" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn("min-w-0 truncate", unread ? "font-semibold" : "font-medium")}>
            {title}
          </span>
          {face && <CoinFace coin={face} size={18} />}
          {when && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{when}</span>}
        </span>
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <span data-code-line="line" className="min-w-0 truncate" title={line}>
            <span className="font-mono text-xs text-muted-foreground">{project}</span>
            <span className="text-muted-foreground"> - </span>
            <span className={GREEN_TEXT}>{step}</span>
          </span>
          {(add + rem > 0 || unread) && (
            <span className="ml-auto flex shrink-0 items-center gap-2">
              {add + rem > 0 && <LineDiff add={add} rem={rem} />}
              {unread && <UnreadDot />}
            </span>
          )}
        </span>
      </span>
    </button>
  )
}

/** A row in Ready or Idle: an icon, the title and one line, and its buttons if any. */
export function SessionRow({
  title,
  sub,
  ready,
  unread,
  acts,
  onOpen,
  pickKey,
}: {
  title: string
  sub: string
  ready?: boolean
  unread?: boolean
  acts?: Act[]
  onOpen?: () => void
  /** Its key in the selection drawn above it: a hold picks the row. */
  pickKey?: string
}) {
  const Icon = ready ? GitPullRequestIcon : CodeXmlIcon
  const pick = usePick(pickKey ?? "", onOpen)
  const pickable = pickKey !== undefined
  return (
    <div className={cn("flex items-center gap-3", !ready && !pick.picked && "opacity-85")}>
      <button
        type="button"
        {...(pickable ? pick.props : { onClick: onOpen })}
        className={cn(
          "-mx-2 my-0.5 flex min-w-0 flex-1 items-center gap-3 rounded-[18px] px-2 py-2 text-left",
          pickable && pick.picked && PICKED,
        )}
      >
        <span
          aria-hidden
          className={cn(
            "inline-flex size-10 shrink-0 items-center justify-center rounded-xl",
            ready ? cn(GREEN_SOFT, GREEN_TEXT) : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-[18px]" />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 font-semibold">
            <span className="truncate">{title}</span>
            {unread && <UnreadDot className="size-2" />}
          </span>
          <span className="block truncate text-sm text-muted-foreground">{sub}</span>
        </span>
      </button>
      {acts && <Acts acts={acts} />}
    </div>
  )
}

/** A tool call's mark: a terminal for a command, a pencil for an edit, a page for a read, red when it failed. */
function ToolIcon({ tool, failed }: { tool: ToolRow; failed?: boolean }) {
  const cls = cn("size-4 shrink-0", failed ? "text-destructive-ink" : "text-muted-foreground")
  if (failed) return <XIcon aria-hidden className={cls} />
  if (tool.term) return <SquareTerminalIcon aria-hidden className={cls} />
  if (tool.add !== undefined) return <PencilIcon aria-hidden className={cls} />
  return <FileTextIcon aria-hidden className={cls} />
}

/** A tool call in a session's or a run's thread: what it did and to what, with the lines it changed. */
export function ToolLine({
  tool,
  spin,
  failed,
}: {
  tool: ToolRow
  spin?: boolean
  failed?: boolean
}) {
  return (
    <div className="flex min-h-10 items-center gap-2.5 rounded-xl px-2 text-sm">
      {spin ? <WorkSpinner className="shrink-0" /> : <ToolIcon tool={tool} failed={failed} />}
      <span className={cn("font-medium", spin && GREEN_TEXT, failed && "text-destructive-ink")}>
        {tool.verb}
      </span>
      {tool.what && (
        <span className="truncate font-mono text-xs text-muted-foreground">{tool.what}</span>
      )}
      {tool.add !== undefined && (
        <LineDiff add={tool.add} rem={tool.rem ?? 0} className="ml-auto" />
      )}
    </div>
  )
}

/** The plan as the thread shows it, numbered, before you say go. */
export function PlanCard({ steps }: { steps: string[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-card p-4 ring-1 ring-border">
      <span className="flex items-center gap-1.5 text-sm font-semibold">
        <MapIcon aria-hidden className="size-4 text-info" />
        Plan
      </span>
      <ol className="flex flex-col gap-1.5 text-sm">
        {steps.map((p, i) => (
          <li key={p} className="flex gap-2">
            <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
            {p}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** The card that takes the box's place while a session waits: a command, a plan or a question. */
export function SlotCard({
  title,
  icon: Icon,
  box,
  note,
  aside,
  acts,
  children,
}: {
  title: string
  icon: LucideIcon
  box?: string
  note?: string
  /** Beside the title, such as the session's pull request pill. */
  aside?: ReactNode
  acts: Act[]
  /** Under the buttons, such as the field for an answer of your own. */
  children?: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-3xl bg-popover p-4 shadow-lg ring-[1.5px] ring-info/40"
    >
      <span className="flex items-center gap-2">
        <h3 className="flex flex-1 items-center gap-2 font-semibold">
          <Icon aria-hidden className="size-[18px] text-info" />
          {title}
        </h3>
        {aside}
      </span>
      {box && <p className="rounded-2xl bg-muted px-3 py-2.5 font-mono text-[13px]">{box}</p>}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      <Acts acts={acts} />
      {children}
    </section>
  )
}

/** A session's pull request, as the pill in its box: red with a failed check, green once all pass. */
export function PrPill({
  n,
  passed,
  words,
  tone,
  onClick,
}: {
  n: number
  passed: boolean
  /** What its checks say, where the host said more than passed or failed. */
  words?: string
  tone?: "green" | "danger" | "muted"
  onClick?: () => void
}) {
  const said = words ?? (passed ? "checks passed" : "1 check failed")
  const look = tone ?? (passed ? "green" : "danger")
  return (
    <button
      type="button"
      aria-label={`Pull request ${n}, ${said}`}
      onClick={onClick}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap",
        look === "green"
          ? cn(GREEN_SOFT, GREEN_TEXT)
          : look === "danger"
            ? "bg-destructive/10 text-destructive-ink"
            : "bg-muted text-muted-foreground",
      )}
    >
      <GitPullRequestIcon aria-hidden className="size-4" />
      {`#${n} · ${said}`}
    </button>
  )
}

/** One section of the work list: its heading and its rows, with no box around either. */
export function WorkGroup({
  name,
  note,
  noteTone,
  ring,
  children,
}: {
  name: string
  note?: ReactNode
  noteTone?: Tone
  /** A small ring on the heading, for a step list's progress. */
  ring?: { done: number; total: number }
  children: ReactNode
}) {
  // A group that lands after its list was drawn (a pull request read, the session's first edit)
  // unfolds into place rather than pushing the groups under it down in one frame.
  const listDrawn = useContext(ListDrawn)
  const [arrives] = useState(() => listDrawn.current)
  const section = (
    <section aria-label={name} className="flex flex-col">
      <h3 className="flex h-7 items-center gap-2 text-[13px] font-semibold text-muted-foreground">
        {ring && <StepRing done={ring.done} total={ring.total} size={18} bare />}
        <span className="flex-1">{name}</span>
        {note !== undefined && (
          <span className={cn("text-xs font-semibold", noteTone && toneText(noteTone))}>
            {note}
          </span>
        )}
      </h3>
      {/* 2px apart so two shaded rows — a hovered row and the running step beside it — never meet. */}
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </section>
  )
  return arrives ? (
    <div className="m-arrive">
      <div>{section}</div>
    </div>
  ) : (
    section
  )
}

/** Whether the work list holding a group had drawn before the group came. */
const ListDrawn = createContext<{ current: boolean }>({ current: false })

export interface WorkListChange {
  path: string
  add: number
  rem: number
}

export interface WorkListMade {
  name: string
  path?: string
}

const prWords = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)
const repoShort = (repo: string) => repo.split("/").filter(Boolean).pop() ?? repo
const fileName = (path: string) => path.split("/").filter(Boolean).pop() ?? path
const FILE_ICON: Record<FileKind, LucideIcon> = {
  code: FileCodeIcon,
  json: FileJsonIcon,
  text: FileTextIcon,
  image: FileImageIcon,
  video: FileVideoIcon,
  audio: FileAudioIcon,
  archive: FileArchiveIcon,
  sheet: FileSpreadsheetIcon,
  config: FileCogIcon,
  file: FileIcon,
}
/** The Lucide icon a changed file wears in the work list and its viewer. */
// oxlint-disable-next-line react/only-export-components
export const fileIconOf = (path: string): LucideIcon => FILE_ICON[fileKindOf(path)]
const focusRow =
  "relative -mx-2 w-[calc(100%+1rem)] rounded-[10px] px-2 after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-[''] hover:bg-accent"

function PrRow({
  pr,
  onOpen,
}: {
  pr: PullRequest
  onOpen?: (url: string) => void
}) {
  const line = prLine(pr)
  const status = prWords(line.words)
  const title = `#${pr.number} ${pr.title}`.trim()
  const short = repoShort(pr.repo)
  const label = `Pull request ${pr.number}, ${pr.title}, ${pr.repo}, ${line.words}. Opens GitHub.`
  const tile =
    pr.state === "merged"
      ? "bg-merged/15 text-merged"
      : pr.state === "closed" || pr.state === "draft" || line.tone === "muted"
        ? "bg-muted text-muted-foreground"
        : line.tone === "danger"
          ? "bg-destructive/12 text-destructive-ink"
          : "bg-success/15 text-success-ink"
  const ink =
    pr.state === "merged"
      ? "text-merged"
      : line.tone === "green"
        ? "text-success-ink"
        : line.tone === "danger"
          ? "text-destructive-ink"
          : "text-muted-foreground"
  const inner = (
    <>
      <span
        aria-hidden
        className={cn(
          "inline-flex size-8 shrink-0 items-center justify-center rounded-[10px]",
          tile,
        )}
      >
        {pr.state === "merged" ? (
          <GitMergeIcon className="size-4" />
        ) : pr.state === "closed" ? (
          <GitPullRequestClosedIcon className="size-4" />
        ) : (
          <GitPullRequestIcon className="size-4" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={cn(
            "truncate text-sm font-semibold",
            (pr.state === "merged" || pr.state === "closed") && "text-muted-foreground",
          )}
        >
          {title}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          {short && <span className="truncate">{short}</span>}
          {short && <span aria-hidden>·</span>}
          {pr.state === "open" && pr.checks === "pending" && (
            <WorkSpinner tone="muted" className="size-3 shrink-0" />
          )}
          <span className={cn("truncate", ink)}>{status}</span>
        </span>
      </span>
      {pr.url && <ExternalLinkIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
    </>
  )
  if (!pr.url)
    return <div className="flex min-h-12 items-center gap-2.5">{inner}</div>
  const url = pr.url
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      onClick={(e) => {
        e.preventDefault()
        ;(onOpen ?? openLink)(url)
      }}
      className="flex min-h-12 items-center gap-2.5 rounded-[10px] text-left"
    >
      {inner}
    </a>
  )
}

function WorkListRow({
  children,
  onClick,
  label,
}: {
  children: ReactNode
  onClick?: () => void
  label?: string
}) {
  if (!onClick)
    return (
      <li>
        <span className="-mx-2 flex min-h-9 w-[calc(100%+1rem)] items-center gap-2.5 px-2 text-sm">
          {children}
        </span>
      </li>
    )
  return (
    <li>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={cn("flex h-9 items-center gap-2.5 text-left", focusRow)}
      >
        {children}
      </button>
    </li>
  )
}

const isWorking = (helper: WorkListHelper) =>
  helper.state === "running" || helper.state === "starting"

/**
 * A session's work beside the thread and in the phone's sheet: one list with a small heading per
 * section and no boxes. Pull requests come first, with finished ones folded where live ones stand
 * beside them, then Steps with done ones folded, Changes by file name, Sub-agents, Jobs and Library.
 */
export function WorkList({
  prs = [],
  steps = [],
  changes = [],
  helpers = [],
  jobs = [],
  made = [],
  live = true,
  onOpenPr,
  onOpenChange,
  onOpenMade,
  onOpenHelper,
  onOpenJob,
  className,
}: {
  prs?: PullRequest[]
  steps?: { t: string; kind: StepKind }[]
  changes?: WorkListChange[]
  helpers?: WorkListHelper[]
  /** Commands left running in the background; one that ended is no longer here. */
  jobs?: BackgroundJob[]
  made?: WorkListMade[]
  /** Whether the session still runs: a step left in progress by an ended run does not spin. */
  live?: boolean
  onOpenPr?: (url: string) => void
  onOpenChange?: (path: string) => void
  onOpenMade?: (file: WorkListMade) => void
  onOpenHelper?: (helper: WorkListHelper) => void
  onOpenJob?: (job: BackgroundJob) => void
  className?: string
}) {
  const [stepsOpen, setStepsOpen] = useState(false)
  const [closedOpen, setClosedOpen] = useState(false)
  const drawn = useRef(false)
  useEffect(() => {
    drawn.current = true
  }, [])

  const doneSteps = steps.filter((s) => s.kind === "done")
  const allDone = steps.length > 0 && doneSteps.length === steps.length
  const openSteps = steps.filter((s) => s.kind !== "done")
  const heading = prHeading(prs)
  const { rows: prList, folded } = prRows(prs)
  const add = changes.reduce((n, c) => n + c.add, 0)
  const rem = changes.reduce((n, c) => n + c.rem, 0)
  const ordered = changesByFile(changes)
  const working = helpers.filter(isWorking)
  const orderedHelpers = [...helpers].sort(
    (a, b) => Number(isWorking(b)) - Number(isWorking(a)),
  )

  return (
    <ListDrawn.Provider value={drawn}>
    <div className={cn("@container", className)}>
      <div className="flex flex-col gap-3 px-4 pt-3 pb-4">
        {prs.length > 0 && (
        <WorkGroup name={heading.name} note={heading.note}>
          {folded.length > 0 && (
            <li>
              <button
                type="button"
                aria-expanded={closedOpen}
                onClick={() => setClosedOpen(!closedOpen)}
                className={cn(
                  "flex h-9 items-center gap-2.5 text-left text-sm text-muted-foreground",
                  focusRow,
                )}
              >
                <span className="flex-1 truncate">{folded.length} closed earlier</span>
                <ChevronRightIcon
                  aria-hidden
                  className={cn("size-4 shrink-0 transition-transform", closedOpen && "rotate-90")}
                />
              </button>
            </li>
          )}
          {closedOpen &&
            folded.map((pr) => (
              <li key={`${pr.repo}#${pr.number}`}>
                <PrRow pr={pr} onOpen={onOpenPr} />
              </li>
            ))}
          {prList.map((pr) => (
            <li key={`${pr.repo}#${pr.number}`}>
              <PrRow pr={pr} onOpen={onOpenPr} />
            </li>
          ))}
        </WorkGroup>
      )}

      {steps.length > 0 && (
        <WorkGroup
          name="Steps"
          ring={{ done: doneSteps.length, total: steps.length }}
          note={`${doneSteps.length} of ${steps.length}`}
          noteTone="green"
        >
          {doneSteps.length > 0 && (
            <li>
              <button
                type="button"
                aria-expanded={stepsOpen}
                onClick={() => setStepsOpen(!stepsOpen)}
                className={cn(
                  "flex h-9 items-center gap-2.5 text-left text-sm text-muted-foreground",
                  focusRow,
                )}
              >
                <CheckIcon aria-hidden className={cn("size-4 shrink-0", GREEN_TEXT)} />
                <span className="flex-1 truncate">
                  {allDone ? `All ${steps.length} done` : `${doneSteps.length} done`}
                </span>
                <ChevronRightIcon
                  aria-hidden
                  className={cn("size-4 shrink-0 transition-transform", stepsOpen && "rotate-90")}
                />
              </button>
            </li>
          )}
          {stepsOpen &&
            doneSteps.map((step) => (
              <li key={step.t}>
                <span className="-mx-2 flex min-h-9 w-[calc(100%+1rem)] items-center gap-2.5 px-2 text-sm text-muted-foreground">
                  <CheckIcon aria-hidden className={cn("size-4 shrink-0", GREEN_TEXT)} />
                  <span className="min-w-0 flex-1 truncate">{step.t}</span>
                </span>
              </li>
            ))}
          {openSteps.map((step, i) =>
            step.kind === "doing" ? (
              <li key={`${i}-${step.t}`}>
                <span className="flex min-h-9 w-[calc(100%+1rem)] -mx-2 items-center gap-2.5 rounded-[10px] bg-primary/12 px-2 text-sm">
                  {live ? (
                    <>
                      <WorkSpinner className="size-4 shrink-0" />
                      <span className={cn("min-w-0 flex-1 truncate font-semibold", GREEN_TEXT)}>
                        {step.t}
                      </span>
                    </>
                  ) : (
                    <>
                      {/* The agent left it in progress when its run ended: nothing works it now. */}
                      <PauseIcon
                        role="img"
                        aria-label="Stopped"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">{step.t}</span>
                    </>
                  )}
                </span>
              </li>
            ) : (
              <li key={`${i}-${step.t}`}>
                <span className="-mx-2 flex min-h-9 w-[calc(100%+1rem)] items-center gap-2.5 px-2 text-sm">
                  <CircleIcon aria-hidden className="size-4 shrink-0 text-muted-foreground/60" />
                  <span className="min-w-0 flex-1 truncate">{step.t}</span>
                </span>
              </li>
            ),
          )}
        </WorkGroup>
      )}

      {changes.length > 0 && (
        <WorkGroup name="Changes" note={<LineDiff add={add} rem={rem} />}>
          {ordered.map((change) => {
            const Icon = FILE_ICON[fileKindOf(change.path)]
            const row = (
              <>
                <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-[13px]">
                  {fileName(change.path)}
                </span>
                <LineDiff add={change.add} rem={change.rem} />
              </>
            )
            return (
              <li key={change.path}>
                {onOpenChange ? (
                  <button
                    type="button"
                    title={change.path}
                    aria-label={`Open the edits to ${shortPath(change.path)}`}
                    onClick={() => onOpenChange(change.path)}
                    className={cn("flex h-9 items-center gap-2.5 text-left", focusRow)}
                  >
                    {row}
                  </button>
                ) : (
                  <span
                    title={change.path}
                    className="-mx-2 flex h-9 w-[calc(100%+1rem)] items-center gap-2.5 px-2"
                  >
                    {row}
                  </span>
                )}
              </li>
            )
          })}
        </WorkGroup>
      )}

      {helpers.length > 0 && (
        <WorkGroup
          name="Sub-agents"
          note={working.length > 0 ? `${working.length} working` : undefined}
          noteTone={working.length > 0 ? "info" : undefined}
        >
          {orderedHelpers.map((helper) => (
            <WorkListRow
              key={helper.id}
              label={`Open sub-agent: ${helper.goal}`}
              onClick={onOpenHelper ? () => onOpenHelper(helper) : undefined}
            >
              {isWorking(helper) ? (
                <WorkSpinner tone="info" className="size-4 shrink-0" />
              ) : helper.state === "idle" ? (
                <PauseIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              ) : helper.state === "failed" ? (
                <XIcon aria-hidden className="size-4 shrink-0 text-danger" />
              ) : (
                <CheckIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              )}
              <span className="min-w-0 flex-1 truncate">{helper.goal}</span>
              <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
                {SUBAGENT_STATUS[helper.state]}
              </span>
            </WorkListRow>
          ))}
        </WorkGroup>
      )}

      {jobs.length > 0 && (
        <WorkGroup name="Jobs" note={`${jobs.length} running`}>
          {jobs.map((job) => (
            <WorkListRow
              key={job.id}
              label={onOpenJob ? `Open job: ${job.description}` : undefined}
              onClick={onOpenJob ? () => onOpenJob(job) : undefined}
            >
              <SquareTerminalIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate" title={job.description}>
                {job.description}
              </span>
            </WorkListRow>
          ))}
        </WorkGroup>
      )}

      {made.length > 0 && (
        <WorkGroup name="Library" note={String(made.length)}>
          {made.slice(0, 8).map((file) => (
            <WorkListRow
              key={file.name}
              label={onOpenMade ? `Open ${file.name}` : undefined}
              onClick={onOpenMade ? () => onOpenMade(file) : undefined}
            >
              <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-sm">{file.name}</span>
            </WorkListRow>
          ))}
        </WorkGroup>
      )}
      </div>
    </div>
    </ListDrawn.Provider>
  )
}

/**
 * The work beside a thread on a tablet or desktop: from 300 px on a tablet and 340 px on a desktop,
 * taking every pixel past the thread's 672 px column where there is room, up to 560 px. Where there
 * isn't, the panel keeps its floor and the column narrows. It comes in from the right edge: with the
 * page it opens with, as the page's own slide (`hub-aside` in `src/index.css`), and on its own when
 * its first work lands later, growing from the edge so the column makes room as it slides in.
 */
export function WorkAside({
  device,
  label = "The work",
  className,
  children,
}: {
  device: Device
  /** What the panel holds, for a reader who lands on it: a code session's work, or a chat's activity. */
  label?: string
  /** A caller that wants a set width rather than the space left over. */
  className?: string
  children: ReactNode
}) {
  // A panel drawn with the page that opens it moves with that page; one that arrives on a page
  // already standing makes its own entrance.
  const [arrives] = useState(() => !pageMoving())
  return (
    <aside
      aria-label={label}
      data-arrives={arrives ? "" : undefined}
      className={cn(
        "m-aside flex flex-[999_1_0%] justify-end overflow-hidden border-l border-border",
        device === "tablet" ? "max-w-[560px] min-w-[300px]" : "max-w-[560px] min-w-[340px]",
        className,
      )}
    >
      {/* The content keeps the panel's floor while the panel grows, pinned to its right edge, so it
       * slides in rather than reflowing from nothing. */}
      <div
        className={cn(
          "h-full w-full shrink-0 overflow-y-auto",
          device === "tablet" ? "min-w-[300px]" : "min-w-[340px]",
        )}
      >
        {children}
      </div>
    </aside>
  )
}
