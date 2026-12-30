/**
 * What a simple chat's finished reply hides, and how it is opened. A calm reply is prose; tapping it
 * reveals one quiet pill — how long the bot worked — and the pill opens the rail: the steps as a
 * list, the way a code session's work panel lists what it touched, in a sheet on a phone and in a
 * panel beside the chat on a bigger screen. A code session is not calm: its work block is in the
 * stream, where a developer reads it.
 */
import { ChevronRightIcon, SparklesIcon, XIcon } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"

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

/** A finished reply: prose, and the one pill its tap reveals until the next tap elsewhere. */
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
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  // A tap anywhere else puts the reply back. A click rather than a press, so scrolling the chat
  // leaves it open, and caught on the way down, so a control that keeps its click still counts.
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("click", outside, true)
    return () => document.removeEventListener("click", outside, true)
  }, [open])
  if (!work) return children
  return (
    <div ref={root} className="flex flex-col gap-1.5">
      {/* A plain tap on the reply's words, never on its own buttons or links, and never a drag
          that selects text. Not a button itself: the reply holds real ones. The reply's markdown
          carries its own data-slot, so guard only the actions row and the real controls. */}
      <div
        data-reveal=""
        data-press=""
        data-open={open || undefined}
        onClick={(event) => {
          if (
            (event.target as Element).closest(
              'button, a, input, textarea, [data-slot="reply-actions"]',
            )
          )
            return
          if (window.getSelection()?.toString()) return
          setOpen((was) => !was)
        }}
        className={cn(
          "-mx-2 cursor-pointer rounded-2xl px-2 py-1 transition-colors hover:bg-muted/50",
          open && "bg-muted/60",
        )}
      >
        {children}
      </div>
      {(
        // The keyboard's way to the same pill: hidden until it holds focus.
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
          className="sr-only self-start rounded-full px-3 text-xs font-medium focus-visible:not-sr-only focus-visible:inline-flex focus-visible:h-11 focus-visible:items-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {open ? "Hide how it worked" : "Show how it worked"}
        </button>
      )}
      {open && (
        <div className="flex max-w-full flex-wrap items-center gap-2 pl-1">
          <button
            type="button"
            onClick={() => onOpen?.(work)}
            className="inline-flex h-11 max-w-full min-w-0 items-center gap-1.5 rounded-full bg-muted px-3.5 text-xs font-medium whitespace-nowrap text-foreground ring-1 ring-border hover:bg-accent"
          >
            <SparklesIcon className="size-3.5 shrink-0 text-(--hub-fg)" aria-hidden />
            <span className="truncate">{subtitleOf(work)}</span>
            <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </div>
      )}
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
