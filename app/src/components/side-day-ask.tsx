/**
 * What waits on the reader, answered where it is seen: one card at a time, the soonest to run out on
 * top and the rest stacked behind it. An answer sends its thread to the line as work. The card only
 * offers an answer it can show whole (`answerable`); anything longer opens its thread.
 */
import { CheckIcon, ChevronRightIcon, Layers2Icon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { CoinFace } from "./coin-face"
import { answerable, askOrder, DAY_ICON, shortChoices, type Wait } from "./side-day-data"
import { TimeLeft } from "./sidebar-threads"

/** How long an answered card takes to leave: `--dur-medium2` in `src/index.css`. */
const LEAVE_MS = 300

const CHOICE =
  "flex min-h-11 min-w-0 items-center gap-2 rounded-2xl bg-muted px-3.5 text-left text-sm font-medium whitespace-nowrap hover:bg-(--hub-soft) hover:text-(--hub-fg)"

interface CardProps {
  wait: Wait
  /** The bot whose host is away, so nothing can be answered now. */
  away?: string
  /** What was answered, while the card leaves. */
  said?: string
  onOpen?: () => void
  onAnswer?: (said: string, line: string) => void
}

function AskCard({ wait, away, said, onOpen, onAnswer }: CardProps) {
  const { ask, bot } = wait
  const Icon = DAY_ICON[wait.kind]
  const here = !away && answerable(ask)
  const across = ask.type === "question" && shortChoices(ask.choices)
  return (
    <div className="flex flex-col gap-2.5 rounded-3xl border border-border bg-card p-3 text-card-foreground">
      <button
        type="button"
        aria-label={`Open ${wait.title}`}
        onClick={onOpen}
        className="-m-1.5 flex min-h-11 items-center gap-2.5 rounded-2xl p-1.5 text-left hover:bg-accent"
      >
        {bot ? (
          <CoinFace coin={bot} size={28} cue={false} />
        ) : (
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-info/12 text-info-ink">
            <Icon aria-hidden className="size-3.5" />
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-muted-foreground">
          {wait.title}
        </span>
        {wait.endsAt !== undefined && !away && <TimeLeft key={wait.endsAt} endsAt={wait.endsAt} />}
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <p className="px-1 text-[15px] leading-snug font-semibold text-balance">
        {ask.type === "question" ? ask.text : "Run this command?"}
      </p>
      {ask.type === "approval" && (
        <code
          className={cn(
            "block rounded-xl bg-terminal px-3 py-2.5 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-terminal-foreground",
            !here && "line-clamp-3",
          )}
        >
          {ask.command}
        </code>
      )}
      {away ? (
        <p className="px-1 text-[13px] text-muted-foreground">Answer when {away} is back</p>
      ) : !here ? (
        <button type="button" onClick={onOpen} className={cn(CHOICE, "justify-center")}>
          Answer in the thread
        </button>
      ) : ask.type === "question" ? (
        <div className={cn("grid gap-1.5", across && "auto-cols-fr grid-flow-col")}>
          {ask.choices.map((choice) => (
            <button
              key={choice}
              type="button"
              data-sound="select"
              onClick={() => onAnswer?.(choice, `You said ${choice}`)}
              className={cn(
                CHOICE,
                across && "justify-center px-1.5",
                said === choice && "bg-(--hub-soft) text-(--hub-fg)",
              )}
            >
              <span className={cn("truncate", !across && "flex-1")}>{choice}</span>
              {said === choice && <CheckIcon aria-hidden className="size-4 shrink-0" />}
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onAnswer?.("no", "Going on without it")}
            className={cn(CHOICE, "justify-center px-2")}
          >
            Don’t allow
          </button>
          <button
            type="button"
            data-sound="accept"
            onClick={() => onAnswer?.("once", "Running the command")}
            className="flex min-h-11 items-center justify-center rounded-2xl bg-(--hub) px-2 text-sm font-semibold whitespace-nowrap text-primary-foreground hover:opacity-90"
          >
            Allow once
          </button>
        </div>
      )}
    </div>
  )
}

export function AskDeck({
  waits,
  away,
  toward = "down",
  onOpen,
  onAnswer,
  className,
}: {
  waits: Wait[]
  away?: string
  /** Which way the line is, for an answered card to leave towards it. */
  toward?: "up" | "down"
  onOpen: (id: string) => void
  onAnswer: (id: string, line: string) => void
  className?: string
}) {
  // The reader can put the top card to the back; one that has gone since is simply skipped.
  const [back, setBack] = useState<string[]>([])
  const [leaving, setLeaving] = useState<{ wait: Wait; said: string }>()
  const deck = useRef<HTMLElement>(null)
  const ordered = askOrder(waits)
  const order = [
    ...ordered.filter((w) => !back.includes(w.id)),
    ...back.flatMap((id) => ordered.filter((w) => w.id === id)),
  ]
  const top = order.at(0)
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setLeaving(undefined), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [leaving])
  if (!top && !leaving) return null
  const goer = leaving && (
    <div inert data-toward={toward} className="day-ask-leave">
      <AskCard wait={leaving.wait} said={leaving.said} />
    </div>
  )
  return (
    <section
      ref={deck}
      tabIndex={-1}
      aria-label="Needs you"
      className={cn(
        "day-dock grid shrink-0 transition-[grid-template-rows] duration-[var(--dur-medium2)] ease-[var(--ease-emphasized-decelerate)] outline-none motion-reduce:transition-none",
        top ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        className,
      )}
    >
      <div className={cn("relative min-h-0", !top && "overflow-hidden")}>
        {top ? (
          <>
            <div key={top.id} className="m-fade relative z-[2]">
              <AskCard
                wait={top}
                away={away}
                onOpen={() => onOpen(top.id)}
                onAnswer={(said, line) => {
                  setLeaving({ wait: top, said })
                  onAnswer(top.id, line)
                  // The pressed button leaves with its card, so the keyboard goes on from the next.
                  deck.current?.focus({ preventScroll: true })
                }}
              />
            </div>
            {order.length > 1 && (
              <button
                type="button"
                onClick={() => setBack([...back.filter((id) => id !== top.id), top.id])}
                className="relative z-[1] -mt-4 flex min-h-13 w-full items-end justify-center rounded-b-3xl border border-border bg-muted px-4 pb-2 text-[13px] font-medium text-muted-foreground hover:text-foreground"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Layers2Icon aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">
                    {order.length - 1} more · {order[1].title}
                  </span>
                </span>
              </button>
            )}
            {goer && <div className="absolute inset-x-0 top-0 z-[3]">{goer}</div>}
          </>
        ) : (
          goer
        )}
      </div>
    </section>
  )
}
