import { createContext, useContext, useState, type ReactNode } from "react"
import {
  ArchiveIcon,
  CheckCircle2Icon,
  LockIcon,
  MapIcon,
  MessageCircleQuestionIcon,
  PencilLineIcon,
  RotateCcwIcon,
  SquareIcon,
  TimerOffIcon,
  ZapIcon,
} from "lucide-react"

import { Refusal } from "@/components/banner"
import { StatusLine } from "@/components/chat/status-line"
import { useCodeFace } from "@/components/chat/code-face"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { sendMessage } from "@/lib/chat"
import { clarifyRead } from "@/lib/clarify"
import type { ToolEvent } from "@/lib/db"
import { WAITING_FOR_ANSWER } from "@/lib/format"
import { COLUMN } from "@/lib/layout"
import {
  DISCARD_LABEL,
  PAUSED_BODY,
  PAUSED_NOTE,
  PAUSED_TITLE,
  ROW_LABEL,
  STALE_NOTE,
  rowLine,
  type PendingRow,
} from "@/lib/pending"
import type { RefusalHold } from "@/lib/refusal"
import { useRefusal, useSaidRefusal } from "@/lib/use-refusal"
import { cn } from "@/lib/utils"

/**
 * The width rule every card the app draws inside a chat shares: the reading column's own
 * COLUMN — full width of its container until that box arrives, then centred inside it — so a
 * card fills a narrow chat and stops at the measure the text sits in on a wide one, never passing
 * it (ADR 0047). The ring stays off: every one of them was drawn without one.
 */
export const CARD_BASE = `${COLUMN} rounded-3xl border ring-0`

/** A card floating in the composer slot, shadowed over the thread behind it. */
export const CARD = `${CARD_BASE} shadow-xl shadow-black/10 dark:shadow-black/40`

/** A card drawn flat in a thread, against the pane rather than over it. */
export const FLAT_CARD = `${CARD_BASE} bg-muted/40`

/**
 * In place of the composer once a plan-mode turn has finished: the plan waits for the user, who
 * picks the mode it runs in.
 */
export function PlanReadyCard({
  autoAvailable,
  model,
  onApprove,
  onKeepPlanning,
}: {
  /** Auto is answered by the plugin on the server, so it needs the plugin. */
  autoAvailable: boolean
  /** The chat's model pill, so the model the plan runs on can change here. */
  model?: ReactNode
  onApprove: (mode: "auto" | "accept_edits") => Promise<void>
  onKeepPlanning: () => Promise<void>
}) {
  const [pending, setPending] = useState<"auto" | "accept_edits" | "keep" | null>(null)
  const refusal = useRefusal()
  const run = (which: NonNullable<typeof pending>, action: () => Promise<void>) => {
    setPending(which)
    void refusal
      .write(which === "keep" ? "keep planning" : "approve that plan", action)
      .finally(() => setPending(null))
  }
  const button = (which: NonNullable<typeof pending>) => ({
    size: "lg" as const,
    className: "h-11",
    disabled: pending !== null,
    onClick: () => run(which, which === "keep" ? onKeepPlanning : () => onApprove(which)),
  })
  return (
    <Card size="sm" className={CARD}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MapIcon className="size-5 text-primary" />
          Plan ready
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-[15px]">
          {autoAvailable
            ? "Approve to let the agent make the changes. In Auto it runs without asking; in Accept edits it still asks before risky commands."
            : "Approve it to let the agent make the changes, or keep planning."}
        </p>
      </CardContent>
      <Refusal hold={refusal} className="mx-(--card-spacing)" />
      <CardFooter className="flex flex-col items-stretch gap-2">
        {model}
        {autoAvailable ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Button {...button("auto")}>
                <ZapIcon data-icon="inline-start" />
                Auto
              </Button>
              <Button variant="outline" {...button("accept_edits")}>
                <PencilLineIcon data-icon="inline-start" />
                Accept edits
              </Button>
            </div>
            <Button variant="ghost" {...button("keep")} className="h-11">
              Keep planning
            </Button>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" {...button("keep")}>
              Keep planning
            </Button>
            <Button {...button("accept_edits")}>Approve</Button>
          </div>
        )}
      </CardFooter>
    </Card>
  )
}

/**
 * In the composer's place while a canvas's build waits on its plan (G6): the plan's own words,
 * with Approve building it and Stop ending the build with nothing published. The composer stays
 * under the card, since a message sent while the plan waits revises it — so the card takes the
 * controls' place, and the field is how the plan is answered with words instead of a press.
 */
export function BuildPlanCard({
  plan,
  onApprove,
  onStop,
}: {
  /** What the build said it will change, as its plan tool filed it. */
  plan: string
  /** Approves the plan: the draft opens and the build carries on. */
  onApprove: () => Promise<unknown>
  /** Stops the build: nothing is published and the draft is kept. */
  onStop: () => Promise<unknown>
}) {
  const [pending, setPending] = useState<"approve" | "stop" | null>(null)
  const refusal = useRefusal()
  const press = (which: "approve" | "stop", action: () => Promise<unknown>) => {
    setPending(which)
    void refusal
      .write(which === "approve" ? "approve that plan" : "stop that build", action)
      .finally(() => setPending(null))
  }
  const button = (which: "approve" | "stop") => ({
    size: "lg" as const,
    className: "h-11",
    disabled: pending !== null,
    onClick: () => press(which, which === "approve" ? onApprove : onStop),
  })
  return (
    <Card size="sm" className={CARD}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MapIcon className="size-5 text-primary" />
          Plan ready
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-[15px]">{plan}</p>
        <p className="mt-2 text-[13px] text-muted-foreground">
          Approve to let the build write the page, or send a message to revise the plan.
        </p>
      </CardContent>
      <Refusal hold={refusal} className="mx-(--card-spacing)" />
      <CardFooter className="flex flex-col items-stretch gap-2">
        <div className="grid grid-cols-2 gap-2">
          <Button {...button("approve")}>
            <CheckCircle2Icon data-icon="inline-start" />
            Approve
          </Button>
          <Button variant="outline" {...button("stop")}>
            <SquareIcon data-icon="inline-start" />
            Stop
          </Button>
        </div>
      </CardFooter>
    </Card>
  )
}

/**
 * The head of a notice in the composer's slot. One place for the icon's size and the words' voice,
 * so the cards in that slot can't drift; a card draws it at the top of its content and keeps its
 * own layout under it.
 */
function NoticeHead({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode
  title: ReactNode
  body?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex min-h-11 items-center gap-3">
      <span className="shrink-0 [&>svg]:size-6">{icon}</span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">{title}</p>
        {body && <p className="text-muted-foreground">{body}</p>}
      </div>
      {action}
    </div>
  )
}

/**
 * The card a chat draws in its composer slot when it cannot go on — blocked, resolved, archived, or a
 * chat its host never made (ADR 0221): one mark, one line, and the one action there is where there is
 * one. Every one of them floats in the composer's place, so a chat that cannot be sent into still
 * reads as the chat it is.
 */
export function NoticeCard({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode
  title: ReactNode
  body?: ReactNode
  action?: ReactNode
}) {
  return (
    <Card size="sm" className={CARD}>
      <CardContent>
        <NoticeHead icon={icon} title={title} body={body} action={action} />
      </CardContent>
    </Card>
  )
}

/** In place of the composer when the session can't go on: a repo it worked in left the project. */
export function BlockedCard({ reason }: { reason: string }) {
  return (
    <NoticeCard
      icon={<LockIcon className="text-muted-foreground" />}
      title="This session is read-only."
      body={reason}
    />
  )
}

/** In place of the composer while the session is resolved. */
export function ResolvedCard({ onReopen }: { onReopen: () => void }) {
  return (
    <NoticeCard
      icon={<CheckCircle2Icon className="text-success" />}
      title="This session is resolved."
      body="Reopen it to send more messages."
      action={
        <Button variant="outline" className="h-11 rounded-full px-4" onClick={onReopen}>
          Reopen
        </Button>
      }
    />
  )
}

/**
 * In place of the composer while Hermes holds this session's queue behind a turn a restart lost
 * (`pending.ts`, `plugin/pending.py`): what is waiting is named, and one button acknowledges the lost
 * turn so the messages behind it run — the TUI's `/discard`, which the app otherwise needs a
 * terminal for. The composer is not drawn beside it, because everything typed there would queue
 * behind the same lost turn and never start.
 */
export function QueuePausedCard({
  rows,
  discarding,
  stale = false,
  onDiscard,
}: {
  rows: PendingRow[]
  discarding: boolean
  /** The host stopped answering: the queue may still be held, so the card stays, saying why it can't act. */
  stale?: boolean
  /** Acknowledges the lost turn, refusing by throwing: the card says the host's words where it asked. */
  onDiscard: () => Promise<unknown>
}) {
  const refusal = useRefusal()
  return (
    <Card size="sm" className={CARD}>
      <CardContent className="space-y-3">
        <NoticeHead
          icon={<TimerOffIcon className="text-warning" />}
          title={PAUSED_TITLE}
          body={PAUSED_BODY}
        />
        <ul className="space-y-1.5">
          {rows.map((row) => (
            <li key={row.id} className="rounded-2xl bg-muted/50 px-3 py-2 text-sm">
              <p className={cn("break-words", row.state === "lost" && "text-muted-foreground")}>
                {rowLine(row.text)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{ROW_LABEL[row.state]}</p>
            </li>
          ))}
        </ul>
        <Refusal hold={refusal} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">{stale ? STALE_NOTE : PAUSED_NOTE}</p>
          <Button
            className="h-11 rounded-full px-4"
            onClick={() => void refusal.write("discard the lost turn", onDiscard)}
            disabled={discarding || stale}
            data-discard-lost
          >
            {DISCARD_LABEL}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** In place of the composer once the session is archived (ADR 0235). */
export function ArchivedCard() {
  return (
    <NoticeCard
      icon={<ArchiveIcon className="text-muted-foreground" />}
      title="This session is archived."
    />
  )
}

/** In a session's thread, an exchange that is neither the agent's nor the user's. */
function ExchangeCard({
  icon,
  title,
  children,
}: {
  icon: ReactNode
  title: string
  children?: ReactNode
}) {
  return (
    <Card size="sm" className={FLAT_CARD}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          {icon}
          {title}
        </CardTitle>
      </CardHeader>
      {children && <CardContent className="space-y-2 text-[15px]">{children}</CardContent>}
    </Card>
  )
}

/** What a clarify call asked and was answered; the call's label is its first question. */
function readClarify(tool: ToolEvent) {
  return clarifyRead(tool.result, tool.label && tool.label !== tool.tool ? tool.label : undefined)
}

/** What the user says to have the agent ask a question it never got an answer for again. */
const ASK_AGAIN = "Ask me that again."

/**
 * Where a card sends a message of its own to the chat it is in (Ask again); a screen that sends a
 * turn some other way than `sendMessage` provides it, and the chat's own engine is the default.
 */
export const AskAgainContext = createContext<((text: string) => Promise<void>) | undefined>(
  undefined,
)

/**
 * The one refusal the thread above a row holds. A card or a row drawn inside a chat's scrolled thread
 * hands its write to the chat that owns it, the way a settings row hands one to its `Screen`: the
 * words stand where the thread says them rather than a scroll away from the control that caused
 * them. A row drawn outside the chat — a routine's message, which renders on its own — has no notice
 * above it, so it says the words in passing instead of holding what nothing draws.
 */
export const ThreadRefusal = createContext<RefusalHold | null>(null)

/** The refusal the thread above this row holds, or one that says the words where there is none. */
export function useThreadRefusal(): RefusalHold {
  const slot = useContext(ThreadRefusal)
  const said = useSaidRefusal()
  return slot ?? said
}

/** What a question left without an answer reads as, drawn like any answer. */
const SKIPPED = "Skipped"

/**
 * How a clarify call ended: what the card calls it, and whether an answer was still owed. Everything
 * else Hermes says — an outcome this app doesn't know, or none at all — reads as no answer.
 */
const CLARIFY_ENDED: Record<string, { title: string; owed: boolean }> = {
  submitted: { title: "Skipped", owed: false },
  cancelled: { title: "Not answered", owed: false },
  undelivered: { title: "Not answered", owed: false },
  timed_out: { title: "No answer", owed: true },
}

/**
 * A clarify call in the thread: its questions and the answers they got. While the run waits it draws
 * no card at all — the form is in the composer slot, so the thread says that in one line and leaves
 * the question to the form.
 */
export function ClarifyCard({
  tool,
  conversationId,
  busy,
}: {
  tool: ToolEvent
  conversationId: string
  /** A reply is streaming in this chat, so nothing can be sent right now. */
  busy?: boolean
}) {
  const running = tool.status === "running"
  const face = useCodeFace()
  const send = useContext(AskAgainContext)
  const [asking, setAsking] = useState(false)
  const { asked, outcome } = readClarify(tool)
  const answered = asked.some((a) => a.answers.length > 0)
  const ended = CLARIFY_ENDED[outcome ?? ""] ?? { title: "No answer", owed: true }
  // The window closed on this question: it was neither answered nor skipped, so it can be asked
  // again. Nothing resumes the expired call — the agent asks afresh, in a new turn.
  const missed = !running && !answered && ended.owed
  const title = answered ? "Answered" : ended.title
  const refusal = useThreadRefusal()
  const askAgain = async () => {
    setAsking(true)
    try {
      await refusal.write("ask that again", () =>
        (send ?? ((text: string) => sendMessage(conversationId, text)))(ASK_AGAIN),
      )
    } finally {
      setAsking(false)
    }
  }
  // While the run waits the form itself is in the composer slot, so the thread says only that it
  // waits: a card there would repeat the question beside the one being answered.
  if (running) return <StatusLine text={WAITING_FOR_ANSWER} />
  // A call nothing has said the outcome of yet claims none. While its turn runs, Hermes's stream has
  // completed it with no result and the answer reaches it from the app or the plugin a moment later;
  // in a thread opened again from rows read mid-call, the call had not returned when they were read.
  // A call the host gave up on is written with its outcome (`timed_out`), so "No answer" waits for it.
  if (!tool.result && (busy || tool.unsettled)) return null
  return (
    <ExchangeCard icon={<MessageCircleQuestionIcon className="size-4" />} title={title}>
      {missed ? (
        <>
          {asked[0]?.question && <p className={face}>{asked[0].question}</p>}
          <Button
            variant="outline"
            size="lg"
            className="h-11"
            disabled={asking || busy}
            onClick={() => void askAgain()}
          >
            <RotateCcwIcon className="size-4" data-icon="inline-start" />
            Ask again
          </Button>
        </>
      ) : (
        answered &&
        asked.map((a, i) => (
          <div key={i} className="space-y-1">
            {a.question && <p className={cn("font-medium", face)}>{a.question}</p>}
            {(a.answers.length ? a.answers : [SKIPPED]).map((answer) => (
              <p
                key={answer}
                className={cn(
                  "rounded-2xl bg-background px-3 py-2 wrap-anywhere whitespace-pre-wrap",
                  face,
                )}
              >
                {answer}
              </p>
            ))}
          </div>
        ))
      )}
    </ExchangeCard>
  )
}

export function PlanApprovedCard() {
  return (
    <ExchangeCard
      icon={<CheckCircle2Icon className="size-4 text-success" />}
      title="Plan approved"
    />
  )
}
