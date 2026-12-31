/**
 * The Receipt card a clarify call leaves in the chat: the bot asked, the question, the choices it
 * offered, and what you picked or said. Read-only, so a reader can see what was answered without
 * the docked question card — except a question whose wait ran out, which can still be answered: its
 * choices and your own words send the unanswered questions and your answers into the chat as one
 * numbered text, since the call that asked them has gone.
 * Every colour is a theme token, so light, dark and AMOLED follow.
 */
import { useState } from "react"
import { CheckIcon, ClockIcon, QuoteIcon, SkipForwardIcon, StarIcon } from "lucide-react"

import { Textarea } from "@/components/ui/textarea"
import {
  answerText,
  type AnswerEntry,
  type Receipt,
  type ReceiptChoice,
  type ReceiptQuestion,
  type ReceiptState,
} from "@/lib/clarify-receipt"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"

const TAG: Record<Exclude<ReceiptState, "answered">, { label: string; icon: typeof ClockIcon }> = {
  skipped: { label: "Skipped", icon: SkipForwardIcon },
  unanswered: { label: "No answer", icon: ClockIcon },
}

function StateTag({ state }: { state: Exclude<ReceiptState, "answered"> }) {
  const { label, icon: Icon } = TAG[state]
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground">
      <Icon aria-hidden className="size-3" />
      {label}
    </span>
  )
}

/** A choice's face, drawn from the same marks whether the card records it or the reader picks it. */
function choiceFace(choice: ReceiptChoice, picked: boolean) {
  return (
    <>
      {picked && <CheckIcon aria-hidden className="size-3.5" strokeWidth={2.5} />}
      {choice.text}
      {picked && <span className="sr-only"> picked</span>}
      {choice.recommended && (
        <StarIcon role="img" aria-label="Recommended" className="size-3 text-warning-ink" />
      )}
    </>
  )
}

function Chip({
  choice,
  instead,
  selected,
  onPress,
}: {
  choice: ReceiptChoice
  instead?: boolean
  /** The reader's pick while the question is answerable, or the answer it sent. */
  selected?: boolean
  onPress?: () => void
}) {
  const picked = selected ?? choice.picked
  const className = cn(
    "inline-flex items-center gap-1.5 rounded-full px-3 whitespace-nowrap",
    instead ? "h-7 text-xs opacity-70" : "h-8 text-[13px]",
    picked
      ? "bg-(--hub-soft) font-semibold text-(--hub-fg)"
      : "font-medium text-muted-foreground ring-1 ring-border",
    // A choice that takes a press is a 44px target: its 32px chip plus 6px of room around it.
    onPress && "relative after:absolute after:-inset-1.5 after:content-['']",
  )
  if (onPress)
    return (
      <button
        type="button"
        data-choice={choice.text}
        data-picked={picked ? "true" : undefined}
        aria-pressed={picked}
        onClick={onPress}
        className={className}
      >
        {choiceFace(choice, picked)}
      </button>
    )
  return (
    <span data-choice={choice.text} data-picked={picked ? "true" : undefined} className={className}>
      {choiceFace(choice, picked)}
    </span>
  )
}

function ChoiceRow({
  choice,
  instead,
  selected,
  onPress,
}: {
  choice: ReceiptChoice
  instead?: boolean
  selected?: boolean
  onPress?: () => void
}) {
  const picked = selected ?? choice.picked
  const className = cn(
    "flex w-full items-start gap-2.5 rounded-[14px] px-3 py-2.5 text-left",
    picked && "bg-(--hub-soft)",
    instead && "opacity-70",
    onPress && "min-h-11 hover:bg-accent",
  )
  const body = (
    <>
      {picked ? (
        <span
          aria-hidden
          className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-(--hub) text-primary-foreground"
        >
          <CheckIcon className="size-3" strokeWidth={2.5} />
        </span>
      ) : (
        <span aria-hidden className="mt-0.5 size-4 shrink-0 rounded-full ring-1 ring-border" />
      )}
      <span
        className={cn(
          "min-w-0 flex-1 text-sm font-medium break-words",
          picked && "text-(--hub-fg)",
        )}
      >
        {choice.text}
      </span>
      {picked && <span className="sr-only"> picked</span>}
      {choice.recommended && (
        <StarIcon
          role="img"
          aria-label="Recommended"
          className="mt-0.5 size-3 shrink-0 text-warning-ink"
        />
      )}
    </>
  )
  if (onPress)
    return (
      <button
        type="button"
        data-choice={choice.text}
        data-picked={picked ? "true" : undefined}
        aria-pressed={picked}
        onClick={onPress}
        className={className}
      >
        {body}
      </button>
    )
  return (
    <span data-choice={choice.text} data-picked={picked ? "true" : undefined} className={className}>
      {body}
    </span>
  )
}

type ChoicePress = {
  /** A tap on a choice: present only while the question can still be answered. */
  onPress?: (choice: string) => void
  /** The reader's picks, where the question is answerable rather than recorded. */
  selected?: string[]
}

function ChoiceList({
  choices,
  instead,
  onPress,
  selected,
}: { choices: ReceiptChoice[]; instead?: boolean } & ChoicePress) {
  return (
    <div data-layout="list" className="flex flex-col gap-1.5">
      {choices.map((choice) => (
        <ChoiceRow
          key={choice.text}
          choice={choice}
          instead={instead}
          selected={selected?.includes(choice.text)}
          onPress={onPress ? () => onPress(choice.text) : undefined}
        />
      ))}
    </div>
  )
}

function ChipList({
  choices,
  instead,
  onPress,
  selected,
}: { choices: ReceiptChoice[]; instead?: boolean } & ChoicePress) {
  return (
    <div data-layout="chips" className="flex flex-wrap gap-1.5">
      {choices.map((choice) => (
        <Chip
          key={choice.text}
          choice={choice}
          instead={instead}
          selected={selected?.includes(choice.text)}
          onPress={onPress ? () => onPress(choice.text) : undefined}
        />
      ))}
    </div>
  )
}

function Choices({
  question,
  instead,
  defaultOpen,
  onPress,
  selected,
}: {
  question: ReceiptQuestion
  instead?: boolean
  defaultOpen?: boolean
} & ChoicePress) {
  const [open, setOpen] = useState(Boolean(defaultOpen))
  const folded = question.shown !== undefined && !open
  const visible = folded
    ? question.choices.filter((_, at) => question.shown?.includes(at))
    : question.choices
  const hidden = question.choices.length - visible.length
  const canFold = question.shown !== undefined && question.shown.length < question.choices.length
  return (
    <>
      {question.list ? (
        <ChoiceList choices={visible} instead={instead} onPress={onPress} selected={selected} />
      ) : (
        <ChipList choices={visible} instead={instead} onPress={onPress} selected={selected} />
      )}
      {canFold && (
        <div className="flex flex-wrap gap-1.5">
          {folded && hidden > 0 ? (
            <button
              type="button"
              aria-expanded={false}
              onClick={() => setOpen(true)}
              className="relative h-8 rounded-full bg-muted px-3 text-[13px] font-semibold whitespace-nowrap after:absolute after:-inset-1.5 after:content-['']"
            >
              +{hidden} more
            </button>
          ) : (
            <button
              type="button"
              aria-expanded={true}
              onClick={() => setOpen(false)}
              className="relative h-8 rounded-full bg-muted px-3 text-[13px] font-semibold whitespace-nowrap after:absolute after:-inset-1.5 after:content-['']"
            >
              Show fewer
            </button>
          )}
        </div>
      )}
    </>
  )
}

/** What a card sent for a question: the picks it took, and words of the reader's own if any. */
interface SentAnswer {
  picks: string[]
  words?: string
}

/** What the reader picked and typed on a question while the card can still send it. */
interface Draft {
  picks: string[]
  words: string
}

/**
 * The question as it reads once this card sent an answer for it: a pick fills its choice and the
 * words are quoted under the question, the shape an answered question already draws.
 */
function answered(question: ReceiptQuestion, sent: SentAnswer): ReceiptQuestion {
  return {
    ...question,
    state: "answered",
    choices: question.choices.map((choice) => ({
      ...choice,
      picked: sent.picks.includes(choice.text),
    })),
    words: sent.words,
  }
}

function QuestionBlock({
  question,
  at,
  total,
  defaultOpen,
  sent,
  draft,
  onDraft,
  answerable,
  showSend,
  canSend,
  sending,
  onSend,
}: {
  question: ReceiptQuestion
  at: number
  total: number
  defaultOpen?: boolean
  /** The answer this card sent for the question, once the chat took it. */
  sent?: SentAnswer
  /** The reader's picks and words for this question while the card can send it. */
  draft?: Draft
  onDraft: (draft: Draft) => void
  /** True while the question waits without an answer and the card can send one. */
  answerable: boolean
  /** A lone question keeps Send beside its own words control; a set shares one at its end. */
  showSend: boolean
  canSend: boolean
  sending: boolean
  /** Sends every answer the card holds as one text. */
  onSend: () => void
}) {
  const [typing, setTyping] = useState(false)
  const picks = draft?.picks ?? []
  const words = draft?.words ?? ""
  const shown = sent ? answered(question, sent) : question
  const tag = shown.state !== "answered" ? shown.state : undefined
  const toggle = (choice: string) =>
    onDraft({
      picks: question.multi
        ? picks.includes(choice)
          ? picks.filter((one) => one !== choice)
          : [...picks, choice]
        : picks[0] === choice
          ? []
          : [choice],
      words,
    })
  return (
    <div
      data-question={at + 1}
      className={cn("flex flex-col gap-2", at > 0 && "border-t border-border pt-3")}
    >
      {total > 1 && (
        <>
          {tag && <StateTag state={tag} />}
          <span className="text-xs font-semibold text-muted-foreground">
            {at + 1} of {total}
          </span>
        </>
      )}
      <p className="m-0 text-[15px] leading-[21px] font-semibold">{shown.question}</p>
      {shown.words && (
        <div className="flex items-start gap-2 rounded-[14px] bg-(--hub-soft) px-3 py-2.5">
          <QuoteIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-(--hub-fg)" />
          <p className="m-0 min-w-0 text-sm font-medium break-words text-foreground">
            {shown.words}
          </p>
        </div>
      )}
      {shown.words && shown.choices.length > 0 && (
        <span className="text-xs font-semibold text-muted-foreground">Instead of</span>
      )}
      {shown.choices.length > 0 && (
        <Choices
          question={shown}
          instead={Boolean(shown.words)}
          defaultOpen={defaultOpen}
          onPress={answerable ? toggle : undefined}
          selected={answerable ? picks : undefined}
        />
      )}
      {answerable && (
        <div className="flex flex-col gap-2">
          {typing && (
            <Textarea
              autoFocus
              value={words}
              aria-label="Your answer in your own words"
              placeholder="Type your answer"
              className="min-h-20 rounded-[14px]"
              onChange={(e) => onDraft({ picks, words: e.target.value })}
            />
          )}
          {(!typing || showSend) && (
            <div className="flex items-center gap-2">
              {!typing && (
                <button
                  type="button"
                  onClick={() => setTyping(true)}
                  className="h-11 rounded-full px-2 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
                >
                  Answer in my own words
                </button>
              )}
              {showSend && (
                <>
                  <span className="flex-1" />
                  <button
                    type="button"
                    disabled={!canSend || sending}
                    onClick={onSend}
                    className="h-11 rounded-full bg-(--hub) px-5 font-semibold text-primary-foreground disabled:opacity-50"
                  >
                    Send
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function AskedCard({
  bot,
  model,
  defaultOpen,
  onAnswer,
}: {
  bot: Bot
  model: Receipt
  /** Stories draw the expanded many-choices state; the reader's own card starts folded. */
  defaultOpen?: boolean
  /**
   * Sends the questions the host left unanswered and the reader's answers as one text of its own,
   * and says whether the chat took it. Absent on a card nothing can be sent from.
   */
  onAnswer?: (text: string) => Promise<boolean>
}) {
  /** The answers this card sent, by question, once the chat took them. */
  const [sent, setSent] = useState<Record<number, SentAnswer>>({})
  /** The reader's picks and words, by question, before the card sends them. */
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [sending, setSending] = useState(false)
  const questions = model.questions
  if (!questions.length) return null
  const single = questions.length === 1
  // A question nothing answered can still be answered, as a text the bot reads in a new turn.
  const answerable = (at: number) =>
    Boolean(onAnswer) && questions[at].state === "unanswered" && sent[at] === undefined
  const entries: AnswerEntry[] = questions.flatMap((question, at) => {
    if (!answerable(at)) return []
    const draft = drafts[at]
    return [{ at, question: question.question, answers: draft?.picks ?? [], words: draft?.words }]
  })
  const going = entries.filter((entry) => answerText([entry]))
  const text = answerText(going)
  const send = async () => {
    if (!text || !onAnswer || sending) return
    setSending(true)
    try {
      if (await onAnswer(text)) {
        setSent((was) => {
          const next = { ...was }
          for (const entry of going)
            next[entry.at] = { picks: entry.answers, words: entry.words?.trim() || undefined }
          return next
        })
      }
    } finally {
      setSending(false)
    }
  }
  // The first question's state as the card draws it: answered here is answered, whatever the call did.
  const first = sent[0] ? "answered" : questions[0].state
  const tag = single && first !== "answered" ? first : undefined
  const dim = single && Boolean(tag)
  return (
    <figure
      data-asked-card=""
      data-state={first}
      aria-label={`Hermes asked: ${questions[0].question}`}
      className={cn(
        "m-0 flex w-full max-w-[520px] flex-col gap-3 self-start rounded-[20px] bg-card px-3.5 pt-3 pb-3.5 ring-1 ring-border",
        dim && "opacity-85",
      )}
    >
      <header className="flex items-center gap-1.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <CoinFace coin={bot} size={20} /> {bot.name} asked
        </span>
        {single && tag ? (
          <span className="ml-auto">
            <StateTag state={tag} />
          </span>
        ) : !single ? (
          <span className="ml-auto text-xs font-semibold text-muted-foreground">
            {questions.length} questions
          </span>
        ) : null}
      </header>
      <div className="flex flex-col gap-3">
        {questions.map((question, at) => (
          <QuestionBlock
            key={`${at}-${question.question}`}
            question={question}
            at={at}
            total={questions.length}
            defaultOpen={defaultOpen}
            sent={sent[at]}
            draft={drafts[at]}
            onDraft={(draft) => setDrafts((was) => ({ ...was, [at]: draft }))}
            answerable={answerable(at)}
            showSend={single}
            canSend={Boolean(text)}
            sending={sending}
            onSend={() => void send()}
          />
        ))}
      </div>
      {!single && entries.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="flex-1" />
          <button
            type="button"
            disabled={!text || sending}
            onClick={() => void send()}
            className="h-11 rounded-full bg-(--hub) px-5 font-semibold text-primary-foreground disabled:opacity-50"
          >
            Send
          </button>
        </div>
      )}
    </figure>
  )
}
