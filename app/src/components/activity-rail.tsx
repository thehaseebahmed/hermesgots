/**
 * What a calm chat's finished reply carries, and how it opens. A calm chat is prose, with one quiet
 * pill under its last reply — how long the bot worked — and the pill opens the rail: the steps as
 * a list, the way a code session's work panel lists what it touched, in a sheet on a phone and in a
 * panel beside the chat on a bigger screen. A code session is not calm: its work block is in the
 * stream, where a developer reads it.
 */
import { ChevronRightIcon, SparklesIcon, XIcon } from "lucide-react"
import { type ReactNode } from "react"

import type { ChatRow } from "@/chat-next/rows"
import { cn } from "@/lib/utils"
import { WorkAside } from "./code-parts"
import { PageSheet } from "./page-frame"
import { useDevice } from "./responsive"
import { WorkRow } from "./work-row"

/** One stretch of work as the rail draws it: the row's own words and its steps. */
export type ActivityWork = Extract<ChatRow, { k: "work" }>

/** The live status pill under the bot's coin: what the bot is doing now, opening the live
 * activity. When the bot is idle it shows its name as a plain label instead — there is no live
 * activity to open, so it is not a button and carries no chevron. It sits almost on the coin and
 * carries no spinner of its own — the coin's working state says the bot is busy. */
export function LiveActivityPill({
  line,
  busy = false,
  onOpen,
}: {
  line: string
  /** The bot works with no step to open yet: the line says so, and takes no press. */
  busy?: boolean
  onOpen?: () => void
}) {
  const base =
    "-mt-1 inline-flex h-7 max-w-[220px] items-center gap-1.5 rounded-full bg-popover/95 px-2.5 text-sm font-semibold whitespace-nowrap text-foreground shadow-sm ring-1 ring-border backdrop-blur-md"
  if (!onOpen) {
    return (
      <span data-live-pill={busy ? "working" : "idle"} className={base}>
        <span className="truncate">{line}</span>
      </span>
    )
  }
  return (
    <button
      type="button"
      data-live-pill="working"
      onClick={onOpen}
      aria-label={`Current action: ${line}. Open activity`}
      className={cn(base, "hover:bg-accent")}
    >
      <span className="truncate">{line}</span>
      <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

/**
 * The status pill under the face folds up and away while Roster hangs from the coin, so Roster can
 * sit 12 px under the face without leaving the name between them. Its box stays in the flow, so
 * the header and the page do not move when it goes; `inert` keeps a folded working pill out of
 * the tab order until it comes back.
 */
export function PillAway({ away, children }: { away: boolean; children: ReactNode }) {
  return (
    <div
      data-away={away || undefined}
      aria-hidden={away || undefined}
      inert={away ? true : undefined}
      className="status-pill-away flex"
    >
      {children}
    </div>
  )
}

/** "5 steps": the line under the panel's heading. */
function stepsOf(work: ActivityWork) {
  const n = work.steps.length
  return `${n} ${n === 1 ? "step" : "steps"}`
}

/** "Worked for 3s - 5 steps": the one line the pill carries, before it opens them. */
function subtitleOf(work: ActivityWork) {
  return `${work.title} - ${stepsOf(work)}`
}

/** A finished reply: prose, and the pill that says how long the bot worked and opens its steps. */
export function ActivityReveal({
  work,
  onOpen,
  children,
}: {
  work?: ActivityWork
  /** Opens the steps in the rail. */
  onOpen?: (work: ActivityWork) => void
  children: ReactNode
}) {
  if (!work) return children
  const line = subtitleOf(work)
  return (
    <div className="flex flex-col gap-1.5">
      {children}
      <div className="flex max-w-full flex-wrap items-center gap-2 pl-1">
        <button
          type="button"
          aria-label={`${line}. Show how it worked`}
          onClick={() => onOpen?.(work)}
          className="inline-flex h-11 max-w-full min-w-0 items-center gap-1.5 rounded-full bg-muted px-3.5 text-xs font-medium whitespace-nowrap text-foreground ring-1 ring-border hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SparklesIcon className="size-3.5 shrink-0 text-(--hub-fg)" aria-hidden />
          <span className="truncate">{line}</span>
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </div>
    </div>
  )
}

/**
 * The step rail: the work panel's own frame beside the chat on a bigger screen, and a sheet from the
 * foot on a phone. Its steps are lines, as the work panel lists what changed — not the stream's
 * step bodies.
 */
export function ActivityRail({
  work,
  onClose,
  inline,
}: {
  work: ActivityWork
  onClose: () => void
  /** In the page's own row, beside the chat, rather than over it. */
  inline?: boolean
}) {
  const device = useDevice()
  const phone = device === "phone" && !inline
  // The same timeline the chat draws, with its collapsible header gone: only the steps, since the
  // sheet's own header and the panel's heading name the stretch and count them.
  const steps = <WorkRow title={work.title} steps={work.steps} done={work.done} bare />
  if (phone)
    return (
      <PageSheet title="Activity" sub={subtitleOf(work)} onClose={onClose} flush>
        <div className="flex flex-col px-4 pt-1 pb-4">{steps}</div>
      </PageSheet>
    )
  return (
    <WorkAside device={device} label="Activity">
      <div className="flex flex-col gap-3 px-4 pt-3 pb-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-[15px] leading-snug font-semibold">{work.title}</h3>
            <p className="truncate text-[13px] leading-snug text-muted-foreground">
              {stepsOf(work)}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close activity"
            onClick={onClose}
            className="-mr-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <XIcon className="size-4" aria-hidden />
          </button>
        </div>
        {steps}
      </div>
    </WorkAside>
  )
}
