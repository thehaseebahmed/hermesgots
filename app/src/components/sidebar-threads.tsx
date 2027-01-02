/**
 * The list under the sidebar's places, for the docked sidebar, the tablet's Inbox panel and the
 * phone's menu alike: the threads the reader pinned, then the inbox.
 *
 * The inbox holds what the reader hasn't dealt with: threads that wait on them, then what routines
 * answered, newest first. A wait wears the time its prompt has left, the soonest first, or nothing
 * where the host waits without limit. One nobody answered in time stays until its thread is opened:
 * a blocked command offers Ask again, while a question the bot answered for itself only says so. An
 * answer goes once it is read, and stays in its routine's runs.
 */
import { CheckCheckIcon, CheckIcon, HistoryIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { Spinner } from "@/components/ui/spinner"
import { EXIT_MS } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { timeLeft } from "@/lib/wait-text"
import { FacedKind } from "./faced-kind"
import { useDevice } from "./responsive"
import { UnreadDot } from "./status-marks"
import { KIND_ICON, waitingRows, type AnswerRow, type Thread } from "./threads-data"

export interface SidebarThreadsProps {
  rows: Thread[]
  answers?: AnswerRow[]
  /** The thread or the answer on screen. */
  current?: string
  onOpen: (t: Thread) => void
  onAnswer?: (a: AnswerRow) => void
  /** Marks answers read without opening them. */
  onRead?: (answers: AnswerRow[]) => void
  /** Has the bot ask again for a command that timed out. */
  onAskAgain?: (t: Thread) => void
}

export function SidebarThreads({
  rows,
  answers = [],
  current,
  onOpen,
  onAnswer,
  onRead,
  onAskAgain,
}: SidebarThreadsProps) {
  const pinned = rows.filter((r) => r.pinned)
  // A pinned thread that waits says so where it is pinned, so no thread is drawn twice.
  const waits = waitingRows(rows).filter((r) => !r.pinned)
  const drawn = useLeaving(answers)
  const row = (r: Thread) => (
    <ThreadLine
      key={r.id}
      row={r}
      current={r.id === current}
      onOpen={() => onOpen(r)}
      onAskAgain={onAskAgain && (() => onAskAgain(r))}
    />
  )
  return (
    <div className="flex flex-col gap-2">
      {pinned.length > 0 && (
        <section aria-label="Pinned" className="flex flex-col">
          <h3 className={HEADING}>Pinned</h3>
          {pinned.map(row)}
        </section>
      )}
      <section aria-label="Inbox" className="flex flex-col">
        <div className="flex items-center">
          <h3 className={cn(HEADING, "flex-1")}>Inbox</h3>
          {onRead && answers.length > 1 && (
            <button
              type="button"
              aria-label="Mark all read"
              onClick={() => onRead(answers)}
              className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <CheckCheckIcon aria-hidden className="size-4" />
            </button>
          )}
        </div>
        {waits.map(row)}
        {drawn.map(({ answer, leaving }) => (
          <AnswerLine
            key={answer.id}
            answer={answer}
            leaving={leaving}
            current={answer.id === current}
            onOpen={() => onAnswer?.(answer)}
            onRead={onRead && (() => onRead([answer]))}
          />
        ))}
        {!waits.length && !drawn.length && (
          <p className="px-3 pb-2 text-sm text-muted-foreground">Nothing new</p>
        )}
      </section>
    </div>
  )
}

const HEADING = "flex min-h-11 items-center px-3 text-[13px] font-semibold text-muted-foreground"

/** The answers to draw: those in the inbox, and for a moment the ones that just left it, closing. */
function useLeaving(answers: AnswerRow[]) {
  const [kept, setKept] = useState(answers)
  const here = new Set(answers.map((a) => a.id))
  const left = kept.filter((a) => !here.has(a.id))
  if (answers.some((a) => !kept.some((k) => k.id === a.id))) setKept([...answers, ...left])
  const gone = left.map((a) => a.id).join("\n")
  useEffect(() => {
    if (!gone) return
    const ids = new Set(gone.split("\n"))
    const timer = setTimeout(() => setKept((all) => all.filter((a) => !ids.has(a.id))), EXIT_MS)
    return () => clearTimeout(timer)
  }, [gone])
  return [
    ...answers.map((answer) => ({ answer, leaving: false })),
    ...left.map((answer) => ({ answer, leaving: true })),
  ].sort((a, b) => b.answer.at - a.answer.at)
}

function AnswerLine({
  answer,
  leaving,
  current,
  onOpen,
  onRead,
}: {
  answer: AnswerRow
  leaving: boolean
  current: boolean
  onOpen: () => void
  onRead?: () => void
}) {
  // A phone has no hover to show the check on: opening the answer reads it there.
  const check = useDevice() === "phone" ? undefined : onRead
  return (
    <div
      inert={leaving}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-[var(--dur-short4)] ease-[var(--ease-emphasized-decelerate)] motion-reduce:transition-none",
        leaving ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
      )}
    >
      <div className="group relative min-h-0 overflow-hidden">
        <button
          type="button"
          aria-current={current ? "page" : undefined}
          onClick={onOpen}
          className={cn(LINE, "hover:bg-accent", current && "bg-accent")}
        >
          {answer.bot ? (
            <FacedKind bot={answer.bot} icon={HistoryIcon} />
          ) : (
            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-routine-soft text-routine-ink">
              <HistoryIcon aria-hidden className="size-3.5" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-sm",
                  current ? "font-medium" : "font-semibold",
                )}
              >
                {answer.name}
              </span>
              <span
                className={cn(
                  "shrink-0 text-xs text-muted-foreground tabular-nums",
                  check && "group-focus-within:invisible group-hover:invisible",
                )}
              >
                {answer.when}
              </span>
            </span>
            <span className="block truncate text-xs text-muted-foreground">{answer.line}</span>
          </span>
        </button>
        {check && (
          <button
            type="button"
            aria-label={`Mark ${answer.name} read`}
            onClick={check}
            className="absolute inset-y-0 right-1 my-auto inline-flex size-11 items-center justify-center rounded-full bg-accent text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground"
          >
            <CheckIcon aria-hidden className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}

/** How long a prompt still waits, moved on when its words change. */
function TimeLeft({ endsAt }: { endsAt: number }) {
  const [now, setNow] = useState(() => Date.now())
  const { words, next } = timeLeft(endsAt - now)
  useEffect(() => {
    if (next === undefined) return
    const timer = setTimeout(() => setNow(Date.now()), next)
    return () => clearTimeout(timer)
  }, [now, next])
  return (
    <span className="shrink-0 text-xs whitespace-nowrap text-info-ink tabular-nums">{words}</span>
  )
}

const LINE = "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left"

interface RowProps {
  row: Thread
  current?: boolean
  onOpen: () => void
  onAskAgain?: () => void
}

function ThreadLine({ row, current, onOpen, onAskAgain }: RowProps) {
  const waiting = row.state === "waiting" && !row.ranOut
  const working = row.state === "working"
  const Icon = KIND_ICON[row.kind]
  const body = (
    <>
      {row.bot ? (
        <FacedKind bot={row.bot} icon={Icon} waiting={waiting} />
      ) : (
        <span
          className={cn(
            "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
            waiting
              ? "bg-info/12 text-info-ink"
              : working
                ? "bg-(--hub-soft) text-(--hub-fg)"
                : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span
          className={cn("block truncate text-sm", row.unread ? "font-semibold" : "font-medium")}
        >
          {row.title}
        </span>
        <span
          className={cn(
            "block truncate text-xs",
            waiting ? "text-info-ink" : "text-muted-foreground",
          )}
        >
          {(row.state === "waiting" && row.reason) || row.line || row.when}
        </span>
      </span>
      {waiting && row.endsAt !== undefined && <TimeLeft key={row.endsAt} endsAt={row.endsAt} />}
      {working && <Spinner aria-label="Working" className="shrink-0 text-(--hub)" />}
      {!working && row.unread && <UnreadDot />}
    </>
  )
  const line = (
    <button
      type="button"
      aria-current={current ? "page" : undefined}
      onClick={onOpen}
      className={cn(LINE, "min-w-0 hover:bg-accent", current && "bg-accent")}
    >
      {body}
    </button>
  )
  if (row.ranOut !== "approval" || !onAskAgain) return line
  return (
    <div className="flex items-center gap-1">
      {line}
      <button
        type="button"
        aria-label={`Ask again: ${row.title}`}
        onClick={onAskAgain}
        className="inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-xs font-semibold whitespace-nowrap text-info-ink hover:bg-accent"
      >
        Ask again
      </button>
    </div>
  )
}
