/**
 * What docks in the composer's place while the bot waits on you: its command to allow, or its
 * question, one page at a time. Hermes asks a call's questions one prompt each, so the card's
 * "1 of 2" is the call's set, and each page's answer goes in on its own.
 */
import { useState } from "react"

import { ApprovalCard, QuestionCard } from "@/components/docked-cards"
import type { Waiting } from "@/chat-next/state"
import { APPROVAL_SAID, HOST, pickedLine } from "@/chat-next/prompt-words"
import { clarifyWire, questionAt } from "@/lib/clarify"
import type { ClarifyQuestion } from "@/lib/db"

/** The answers offered when the host names none. */
const FALLBACK = [HOST.once, HOST.no]

/**
 * The card's place while a call's next question is on its way: the composer must not draw between
 * prompts, since a message typed there reads as answering the bot's turn instead of the question.
 */
export function NextQuestionCard({ botName }: { botName: string }) {
  return (
    <section
      aria-label="Next question"
      className="mx-3 flex flex-col gap-3 rounded-3xl bg-popover p-4 shadow-lg ring-1 ring-border"
    >
      <div>
        <p className="text-xs font-medium text-muted-foreground">{botName} asks</p>
        <h3 className="font-semibold">Next question…</h3>
      </div>
      <div className="flex flex-col gap-2" aria-hidden="true">
        <span className="h-12 animate-pulse rounded-2xl bg-muted" />
        <span className="h-12 w-4/5 animate-pulse rounded-2xl bg-muted" />
      </div>
    </section>
  )
}

export interface PromptAnswer {
  value: string
  text: string
  deny?: boolean
}

export function PromptDock({
  botName,
  waiting,
  questionSet,
  onAnswer,
  onOwnWords,
}: {
  botName: string
  waiting: Waiting
  questionSet?: ClarifyQuestion[]
  onAnswer: (answer: PromptAnswer) => void
  onOwnWords: () => void
}) {
  const [picks, setPicks] = useState<string[]>([])

  if (waiting.kind === "approval") {
    // A host that names no answers gets the two every host takes.
    const named = waiting.choices.length ? waiting.choices : FALLBACK
    const offered = (Object.keys(HOST) as (keyof typeof HOST)[]).filter((answer) =>
      named.includes(HOST[answer]),
    )
    return (
      <ApprovalCard
        key={waiting.promptId}
        botName={botName}
        plain={waiting.description}
        command={waiting.command}
        offered={offered}
        why={waiting.why}
        runsOn={waiting.runsOn}
        boundary={waiting.boundary}
        effect={waiting.effect}
        onAnswer={(answer) =>
          onAnswer({
            value: HOST[answer],
            text: APPROVAL_SAID[answer],
            ...(answer === "no" ? { deny: true } : {}),
          })
        }
      />
    )
  }

  const at = questionSet ? questionAt(questionSet, waiting.question) : -1
  const pages = at >= 0 && questionSet ? questionSet.length : 1
  const send = (chosen: string[]) =>
    onAnswer({
      value: clarifyWire(waiting.multiSelect ? chosen : (chosen[0] ?? null)),
      text: pickedLine(chosen),
    })
  return (
    <QuestionCard
      key={waiting.promptId}
      botName={botName}
      page={at >= 0 ? at + 1 : 1}
      pages={pages}
      question={waiting.question}
      choices={waiting.choices}
      recommended={waiting.recommended}
      multi={waiting.multiSelect}
      picked={picks}
      onPick={(choice) => {
        if (!waiting.multiSelect) return send([choice])
        setPicks(
          picks.includes(choice) ? picks.filter((one) => one !== choice) : [...picks, choice],
        )
      }}
      onNext={() => {
        send(picks)
        setPicks([])
      }}
      onOwnWords={onOwnWords}
      onSkip={() => {
        send([])
        setPicks([])
      }}
    />
  )
}
