/**
 * A canvas's History and the parts around its page (`docs/specs/canvas-build.md`): the edit button
 * that floats over a phone's page and carries a build's progress, the phases as three bars, the
 * History list of builds, the pane it sits in beside the page from a tablet up, and a build's run,
 * read only, drawn as a code session's chat.
 */
import {
  HistoryIcon,
  OctagonXIcon,
  PencilIcon,
  RotateCcwIcon,
  SquareIcon,
  XIcon,
} from "lucide-react"
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react"

import type { Connection } from "@/chat-next/api"
import type { HistoryRow } from "@/lib/canvas-view"
import { SubAgentChat } from "@/screens/sub-agent-sheet"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import type { Phase } from "./canvas-data"
import { WorkAside } from "./code-parts"
import { PillButton } from "./page-frame"
import type { Device } from "./responsive"
import { GREEN_FILL, StepRing, WorkSpinner } from "./work-marks"

const PHASE_NAMES = ["Planning", "Building", "Checking on phone and tablet"]

/** Which of the three phases a build is in: planning (or its plan waiting), building, checking. */
const phaseAt = (p: Phase) => (p === "planning" || p === "waiting" ? 0 : p === "building" ? 1 : 2)

/** The three phases as bars: done ones filled, the one working now pulsing, a waiting plan blue. */
export function PhaseBars({ phase, className }: { phase: Phase; className?: string }) {
  const now = phaseAt(phase)
  return (
    <ol aria-label="Phases" className={cn("flex gap-1.5", className)}>
      {PHASE_NAMES.map((name, i) => (
        <li
          key={name}
          aria-current={i === now ? "step" : undefined}
          className={cn(
            "h-1 flex-1 rounded-full",
            i < now
              ? GREEN_FILL
              : i === now
                ? phase === "waiting"
                  ? "bg-info"
                  : "animate-pulse bg-foreground/60 motion-reduce:animate-none"
                : "bg-foreground/10",
          )}
        >
          <span className="sr-only">{name}</span>
        </li>
      ))}
    </ol>
  )
}

/**
 * Where a first version will stand while it builds, from a tablet up: the phases, the one working
 * now and the page's shape greyed, the run itself beside it in the History pane.
 */
export function FirstBuild({ phase }: { phase: Phase }) {
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 p-8">
      <PhaseBars phase={phase} />
      <p className="flex items-center gap-2 text-sm font-medium">
        {phase === "waiting" ? (
          "The plan waits for your OK"
        ) : (
          <>
            <WorkSpinner className="size-4" />
            {PHASE_NAMES[phaseAt(phase)]} the first version
          </>
        )}
      </p>
      <div aria-hidden className="m-skeleton flex flex-col gap-3 opacity-60">
        <span className="m-skeleton-block h-6 w-1/3 rounded-full" />
        <div className="grid grid-cols-3 gap-3">
          <span className="m-skeleton-block h-20 rounded-2xl" />
          <span className="m-skeleton-block h-20 rounded-2xl" />
          <span className="m-skeleton-block h-20 rounded-2xl" />
        </div>
        <span className="m-skeleton-block h-40 rounded-2xl" />
      </div>
    </div>
  )
}

/** How the edit button stands: at rest, a build working, its plan waiting, or a change that failed. */
export type FabState =
  | { kind: "rest" }
  | { kind: "working"; phase: Phase }
  | { kind: "wait" }
  | {
      kind: "failed"
    }

/**
 * The edit button over a phone's page, icon only as every floating button is: a pencil at rest, the
 * build's progress as a ring while it works, a blue mark while its plan waits and a red one after a
 * change that failed. At rest it opens into the box, growing from its corner to the box's width, and
 * folds back the same way. It steps out of the way while the page scrolls down.
 *
 * A tap anywhere outside the open box, the page's own frame included, says `onOutside`; whether that
 * folds the box is the caller's, since a box with words in it stays.
 */
export function EditMorph({
  state,
  open,
  hidden,
  onFab,
  onOutside,
  children,
}: {
  state: FabState
  open: boolean
  hidden?: boolean
  onFab: () => void
  onOutside: () => void
  children: ReactNode
}) {
  const label =
    state.kind === "rest"
      ? "Change it"
      : state.kind === "working"
        ? "See the change at work"
        : state.kind === "wait"
          ? "The plan waits for your OK"
          : "Why the change didn’t go through"
  const shell = useRef<HTMLDivElement>(null)
  const outside = useEffectEvent(onOutside)
  // The box inside keeps its open width while the shell grows and shrinks around it, so its words
  // never reflow mid-move. That width is the page's, measured, since the viewport's can be wider.
  useEffect(() => {
    const el = shell.current
    const page = el?.parentElement
    if (!el || !page) return
    const fit = () => el.style.setProperty("--box-w", `${page.clientWidth - 24}px`)
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(page)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!open) return
    shell.current?.querySelector("textarea")?.focus()
    const down = (e: PointerEvent) => {
      if (!shell.current?.contains(e.target as Node)) outside()
    }
    // A tap on the page lands in its frame, which the document never hears: the window blurs and
    // the frame takes focus. A file picker blurs it too, but leaves focus where it was.
    const blur = () =>
      setTimeout(() => {
        if (document.activeElement?.tagName === "IFRAME") outside()
      })
    document.addEventListener("pointerdown", down, true)
    window.addEventListener("blur", blur)
    return () => {
      document.removeEventListener("pointerdown", down, true)
      window.removeEventListener("blur", blur)
    }
  }, [open])
  const gone = hidden && !open
  return (
    <div
      ref={shell}
      className={cn(
        "absolute right-3 bottom-3 z-10 flex justify-end overflow-hidden shadow-sm ring-1 ring-border",
        "transition-[width,height,border-radius,background-color,translate,opacity] duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
        open ? "rounded-[26px] bg-muted" : "rounded-3xl bg-background/85 backdrop-blur-md",
        gone && "pointer-events-none translate-y-24 opacity-0",
        state.kind === "wait" && !open && "ring-2 ring-info",
        state.kind === "failed" && !open && "ring-2 ring-destructive",
      )}
      style={{
        width: open ? "calc(100% - 1.5rem)" : 48,
        height: open ? "auto" : 48,
        interpolateSize: "allow-keywords",
      }}
    >
      <div
        inert={!open}
        className={cn(
          "w-(--box-w) shrink-0 self-end transition-opacity motion-reduce:transition-none",
          open ? "opacity-100 delay-100 duration-200" : "opacity-0 duration-100",
        )}
      >
        {children}
      </div>
      <button
        type="button"
        aria-label={label}
        onClick={onFab}
        tabIndex={open || gone ? -1 : undefined}
        className={cn(
          "absolute right-0 bottom-0 inline-flex size-12 items-center justify-center rounded-full text-foreground transition-[opacity,background-color] hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none [&_svg]:size-5",
          open
            ? "pointer-events-none opacity-0 duration-100"
            : "opacity-100 delay-100 duration-200",
        )}
      >
        {state.kind === "rest" ? (
          <PencilIcon aria-hidden />
        ) : state.kind === "working" ? (
          <StepRing done={phaseAt(state.phase) + 0.5} total={3} size={36} bare />
        ) : state.kind === "wait" ? (
          <span aria-hidden className="size-3 rounded-full bg-info" />
        ) : (
          <OctagonXIcon aria-hidden className="text-destructive-ink" />
        )}
      </button>
    </div>
  )
}

/**
 * History: one row a build, newest first — the version it made, how it ended without one, or the
 * phase it is in. A row with a run behind it opens it; a version with none (a going back, a Gallery
 * update, one kept from before builds) is a row to read.
 */
export function HistoryList({
  rows,
  onOpen,
}: {
  rows: HistoryRow[]
  onOpen: (row: HistoryRow) => void
}) {
  if (!rows.length) return <p className="px-3 text-sm text-muted-foreground">Nothing built yet.</p>
  return (
    <ul aria-label="Builds" className="flex flex-col gap-0.5">
      {rows.map((r) => {
        const body = (
          <>
            <span
              className={cn(
                "inline-flex h-7 min-w-9 shrink-0 items-center justify-center rounded-full px-2 text-xs font-semibold tabular-nums",
                r.live
                  ? cn(GREEN_FILL, "text-background")
                  : r.kind === "failed"
                    ? "bg-destructive/10 text-destructive-ink"
                    : "bg-muted",
              )}
            >
              {r.kind === "version" ? (
                `v${r.version}`
              ) : r.kind === "working" ? (
                <WorkSpinner className="size-4" />
              ) : (
                <OctagonXIcon aria-label="Not changed" className="size-4" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px]">{r.line}</span>
              {r.sub && (
                <span
                  className={cn(
                    "block truncate text-xs",
                    r.kind === "failed" ? "text-destructive-ink" : "text-muted-foreground",
                  )}
                >
                  {r.sub}
                </span>
              )}
            </span>
          </>
        )
        return (
          <li key={r.id}>
            {r.session ? (
              <button
                type="button"
                onClick={() => onOpen(r)}
                className="flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-accent"
              >
                {body}
              </button>
            ) : (
              <div className="flex min-h-11 items-center gap-3 px-3 py-2.5">{body}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** The head of the History pane: its name and the cross that closes it. */
export function HistoryHead({ onClose }: { onClose: () => void }) {
  return (
    <header className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-2">
      <h2 className="flex flex-1 items-center gap-2 text-base font-semibold">
        <HistoryIcon aria-hidden className="size-4" />
        History
      </h2>
      <button
        type="button"
        aria-label="Close History"
        onClick={onClose}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
      >
        <XIcon aria-hidden className="size-5" />
      </button>
    </header>
  )
}

/** Ends a build that is working: nothing is published, and the page stays the version it was. */
export function StopBuild({ onStop, busy }: { onStop: () => void; busy?: boolean }) {
  return (
    <button
      type="button"
      aria-label="Stop the build"
      onClick={onStop}
      disabled={busy}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent disabled:opacity-50"
    >
      <SquareIcon aria-hidden className="size-4 fill-current" />
    </button>
  )
}

/** The head of a run: its version or ask, Go back where it isn't live, and the cross back. */
export function RunHead({
  title,
  sub,
  onGoBack,
  onStop,
  stopping,
  onClose,
  closeLabel = "Back to History",
}: {
  title: string
  sub?: string
  onGoBack?: () => void
  /** A build still working can be stopped from its run. */
  onStop?: () => void
  stopping?: boolean
  onClose?: () => void
  closeLabel?: string
}) {
  return (
    <header className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{title}</span>
        {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
      {onGoBack && (
        <PillButton size={44} onClick={onGoBack}>
          <RotateCcwIcon aria-hidden className="size-3.5" />
          Go back
        </PillButton>
      )}
      {onStop && <StopBuild onStop={onStop} busy={stopping} />}
      {onClose && (
        <button
          type="button"
          aria-label={closeLabel}
          onClick={onClose}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
        >
          <XIcon aria-hidden className="size-5" />
        </button>
      )}
    </header>
  )
}

/** A build's run, read only: its session's chat as a code session draws it, then what waits on you. */
export function BuildRun({
  bot,
  connection,
  session,
  working,
  children,
}: {
  bot: Bot
  connection: Connection
  session: string
  working: boolean
  /** Under the chat: the plan waiting for an OK. */
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-4">
      <SubAgentChat bot={bot} connection={connection} session={session} working={working} />
      {children}
    </div>
  )
}

/** The History pane beside the page from a tablet up: its list or a run, and the box at its foot. */
export function HistoryPane({
  device,
  children,
  box,
}: {
  device: Device
  children: ReactNode
  box?: ReactNode
}) {
  return (
    <WorkAside device={device} label="History">
      <div className="flex h-full flex-col">
        {children}
        {box && <div className="shrink-0 border-t border-border p-3">{box}</div>}
      </div>
    </WorkAside>
  )
}
