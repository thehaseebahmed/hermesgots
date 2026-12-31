/**
 * What docks in the composer's place when the bot needs you, so the answer is under your thumb. An
 * approval keeps its four answers with its command always in sight, and puts the host's why,
 * machine and reach one tap away in a "Why this?" sheet. A question pages through "1 of 2", ticks
 * for several, and always offers your own words.
 */
import { CheckIcon, ChevronRightIcon } from "lucide-react"
import { useState } from "react"
import { createPortal } from "react-dom"

import {
  approvalFacts,
  approvalLines,
  type ApprovalBoundary,
  type ApprovalEffect,
} from "@/lib/approval-context"
import { cn } from "@/lib/utils"
import { spoken } from "@/lib/words"
import { rowLine, type PendingRow } from "@/chat-next/pending"
import { Layer, Presence } from "./presence"
import { BottomSheet, SheetHead } from "./sheets"

export type ApprovalAnswer = "no" | "once" | "chat" | "always"

interface ApprovalCardProps {
  botName: string
  /** What the command does, in plain words, under it. */
  plain?: string
  command: string
  /** The answers the host offers; all four where it doesn't say. */
  offered?: ApprovalAnswer[]
  /** Why Hermes asked, in its own sentence, when the host says. */
  why?: string
  /** The machine that runs the command, when it is not the agent's own. */
  runsOn?: string
  /** What the host knows the command can reach: files and network. */
  boundary?: ApprovalBoundary
  /** What a connector call will do: action, recipients, account and whether it can be undone. */
  effect?: ApprovalEffect
  onAnswer?: (answer: ApprovalAnswer) => void
}

/** A why sentence with its backticked rule names drawn as code. */
function withCode(sentence: string) {
  return sentence.split("`").map((part, at) =>
    at % 2 ? (
      <code key={at} className="font-mono text-[0.95em] text-foreground">
        {part}
      </code>
    ) : (
      part
    ),
  )
}

export function ApprovalCard({
  botName,
  plain,
  command,
  offered = ["no", "once", "chat", "always"],
  why,
  runsOn,
  boundary,
  effect,
  onAnswer,
}: ApprovalCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const has = (answer: ApprovalAnswer) => offered.includes(answer)
  const lines = approvalLines({ boundary, effect })
  const facts = approvalFacts({ runsOn, boundary })
  const whyText = why?.trim()
  const detailLabel = whyText ? "Why this?" : "Details"
  const hasDetails = Boolean(whyText || facts.length > 0)
  const hasContext = Boolean(lines.effect || lines.unavailable || hasDetails)
  const title = `${botName} wants to run a command`
  return (
    <section
      aria-label={title}
      className="mx-3 flex flex-col rounded-3xl bg-popover p-4 shadow-lg ring-1 ring-border"
    >
      <h3 className="font-semibold">{title}</h3>
      <div className="mt-3">
        {plain && <p className="text-sm text-muted-foreground">{plain}</p>}
        <code
          className={cn(
            "block max-h-40 overflow-y-auto rounded-xl bg-muted px-3 py-2 font-mono text-xs break-all",
            plain && "mt-1",
          )}
        >
          {command}
        </code>
      </div>
      {hasContext && (
        <div className="mt-3 flex flex-col items-start gap-1">
          {lines.effect && (
            <p
              className="text-xs leading-relaxed break-words text-muted-foreground"
              data-slot="approval-effect"
            >
              {lines.effect}
            </p>
          )}
          {lines.unavailable && (
            <p
              className="text-xs leading-relaxed font-medium break-words text-destructive-ink"
              data-slot="approval-unavailable"
            >
              {lines.unavailable}
            </p>
          )}
          {hasDetails && (
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen(true)}
              className="-ml-2 flex items-center gap-1 self-start rounded-full px-2 py-1 text-xs font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
            >
              {detailLabel}
              <ChevronRightIcon aria-hidden className="size-3.5" />
            </button>
          )}
        </div>
      )}
      <div className="mt-3 grid grid-cols-3 gap-2">
        {has("no") && (
          <button
            type="button"
            onClick={() => onAnswer?.("no")}
            className="h-12 rounded-full bg-muted font-semibold whitespace-nowrap hover:bg-accent"
          >
            Don’t allow
          </button>
        )}
        {has("once") && (
          <button
            type="button"
            data-sound="accept"
            onClick={() => onAnswer?.("once")}
            className={cn(
              has("no") ? "col-span-2" : "col-span-3",
              "h-12 rounded-full bg-(--hub) font-semibold whitespace-nowrap text-primary-foreground",
            )}
          >
            Allow once
          </button>
        )}
        {has("chat") && (
          <button
            type="button"
            data-sound="accept"
            onClick={() => onAnswer?.("chat")}
            className="col-span-3 h-12 rounded-full bg-muted font-medium whitespace-nowrap hover:bg-accent"
          >
            Allow in this chat
          </button>
        )}
        {has("always") && (
          <button
            type="button"
            data-sound="accept"
            onClick={() => onAnswer?.("always")}
            className="col-span-3 h-12 rounded-full font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
          >
            Always allow
          </button>
        )}
      </div>
      {createPortal(
        <Presence>
          {detailsOpen && (
            <Layer className="fixed inset-0 z-40">
              <BottomSheet label={detailLabel} onClose={() => setDetailsOpen(false)}>
                <SheetHead title={detailLabel} onClose={() => setDetailsOpen(false)} />
                {whyText && (
                  <p
                    className="px-1 text-sm leading-relaxed break-words text-muted-foreground"
                    data-slot="approval-why"
                  >
                    {withCode(whyText)}
                  </p>
                )}
                {facts.length > 0 && (
                  <dl className="mx-1 flex flex-col divide-y divide-border text-sm">
                    {facts.map((fact) => (
                      <div
                        key={fact.label}
                        className="flex items-start justify-between gap-4 py-2.5"
                        data-slot="approval-fact"
                      >
                        <dt className="shrink-0 text-muted-foreground">{fact.label}</dt>
                        <dd className="text-right font-medium break-words">{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </BottomSheet>
            </Layer>
          )}
        </Presence>,
        document.body,
      )}
    </section>
  )
}

interface QuestionCardProps {
  botName: string
  page: number
  pages: number
  question: string
  choices: string[]
  /** The choice the bot marked as its pick, drawn with a badge. */
  recommended?: string
  /** Ticks for several; without it a choice answers at once. */
  multi?: boolean
  picked?: string[]
  onPick?: (choice: string) => void
  onNext?: () => void
  onOwnWords?: () => void
  /** Goes on with no answer: Hermes records the question as skipped. */
  onSkip?: () => void
}

export function QuestionCard({
  botName,
  page,
  pages,
  question,
  choices,
  recommended,
  multi,
  picked = [],
  onPick,
  onNext,
  onOwnWords,
  onSkip,
}: QuestionCardProps) {
  return (
    <section
      aria-label={question}
      className="mx-3 flex flex-col gap-3 rounded-3xl bg-popover p-4 shadow-lg ring-1 ring-border"
    >
      <div>
        <p className="text-xs font-medium text-muted-foreground">
          {pages > 1 ? `${botName} asks · ${page} of ${pages}` : `${botName} asks`}
        </p>
        <h3 className="font-semibold">{question}</h3>
      </div>
      <div
        role={multi ? "group" : undefined}
        aria-label={multi ? question : undefined}
        className="flex flex-col gap-2"
      >
        {choices.map((c) => {
          const on = picked.includes(c)
          return (
            <button
              key={c}
              type="button"
              role={multi ? "checkbox" : undefined}
              aria-checked={multi ? on : undefined}
              onClick={() => onPick?.(c)}
              className={cn(
                "flex min-h-12 items-center gap-3 rounded-2xl px-4 py-2 text-left font-medium",
                on ? "bg-(--hub-soft)" : "bg-muted hover:bg-accent",
              )}
            >
              {multi && (
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-5 items-center justify-center rounded-md",
                    on
                      ? "bg-(--hub) text-primary-foreground"
                      : "ring-2 ring-muted-foreground/50 ring-inset",
                  )}
                >
                  {on && <CheckIcon className="size-3.5" />}
                </span>
              )}
              <span className="min-w-0 flex-1 break-words">{c}</span>
              {c === recommended && (
                <span className="shrink-0 rounded-full bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  Recommended
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className="flex items-center gap-2">
        {onOwnWords && (
          <button
            type="button"
            onClick={onOwnWords}
            className="h-11 rounded-full px-2 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
          >
            Answer in my own words
          </button>
        )}
        <span className="flex-1" />
        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="h-11 rounded-full px-3 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
          >
            Skip
          </button>
        )}
        {multi && (
          <button
            type="button"
            onClick={onNext}
            className="h-11 rounded-full bg-(--hub) px-5 font-semibold text-primary-foreground"
          >
            Next
          </button>
        )}
      </div>
    </section>
  )
}

/**
 * In place of the composer while Hermes holds this session's queue behind a turn a restart lost
 * (`pending.ts`, `plugin/pending.py`, ADR 0108): the held messages are named, and one button
 * acknowledges the lost turn so the messages behind it run — the TUI's `/discard`, from the phone.
 * The composer is not drawn beside it, because everything typed there would queue behind the same
 * lost turn and never start.
 */
export function QueuePausedCard({
  rows,
  stale = false,
  onDiscard,
}: {
  rows: PendingRow[]
  /** The host stopped answering: the queue may still be held, so the card stays, saying why. */
  stale?: boolean
  /** Acknowledges the lost turn, refusing by throwing: the card says the host's words where asked. */
  onDiscard: () => Promise<unknown>
}) {
  const [discarding, setDiscarding] = useState(false)
  const [said, setSaid] = useState<string>()
  const press = () => {
    setDiscarding(true)
    setSaid(undefined)
    void Promise.resolve()
      .then(onDiscard)
      .catch((error: unknown) => setSaid(spoken(error, "Couldn’t discard the lost turn.")))
      .finally(() => setDiscarding(false))
  }
  return (
    <section
      aria-label="This session’s queue is paused."
      className="mx-3 flex flex-col rounded-3xl bg-popover p-4 shadow-lg ring-1 ring-border"
    >
      <h3 className="font-semibold">This session’s queue is paused.</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        A turn didn’t finish when the server restarted, and nothing behind it runs until it’s
        discarded.
      </p>
      <ul className="mt-3 flex flex-col gap-1.5">
        {rows.map((row) => (
          <li key={row.id} className="rounded-2xl bg-muted px-3 py-2 text-sm">
            <p className={cn("break-words", row.lost && "text-muted-foreground")}>
              {rowLine(row.text)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {row.lost ? "Lost when the server restarted" : "Waiting"}
            </p>
          </li>
        ))}
      </ul>
      {said && (
        <p
          role="alert"
          className="mt-3 text-xs leading-relaxed font-medium break-words text-destructive-ink"
        >
          {said}
        </p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        {stale
          ? "The host didn’t answer, so the queue can’t be cleared right now."
          : "The lost message stays in the transcript."}
      </p>
      <button
        type="button"
        data-discard-lost
        onClick={press}
        disabled={discarding || stale}
        className="mt-3 h-12 rounded-full bg-(--hub) font-semibold whitespace-nowrap text-primary-foreground disabled:opacity-50"
      >
        Discard lost turn
      </button>
    </section>
  )
}
