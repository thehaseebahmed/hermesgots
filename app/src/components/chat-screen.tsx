/**
 * Chat, as Detail 2 draws it: the log, work line, docked approval and question, queue and
 * steer, in the redesign's shape. Each `start` is one of the board's frames; from there the screen
 * answers taps (open the steps, answer the OK, tick a choice, type while it works, stop it) so a
 * reviewer can try the moment rather than only look at it.
 */
import { useMemo, useRef, useState } from "react"

import { LiveTab, StuckCard } from "./browse-parts"
import { AskedCard } from "./asked-card"
import { LiveActivityPill } from "./activity-rail"
import { VoiceProvider } from "./block-actions"
import { BOTS, botById, THREE, type Bot } from "./bots"
import { FaceButton } from "./face-button"
import {
  AccountLine,
  AnswerLine,
  BotText,
  CompactionLine,
  DayLine,
  Failed,
  HandoffCard,
  MyBubble,
  RoutineMessage,
  ScrollToEnd,
  StatusLine,
  ThreadCard,
  WaitLine,
  WorkRow,
} from "./chat-parts"
import { chatSeed, askedReceipt, type ChatItem, type ChatStart } from "./chat-seed"
import { useCallPanel } from "./call-panel"
import { StartEmpty } from "./start-empty"
import { ChatSkeleton } from "./chat-skeleton"
import { Spinner } from "./ui/spinner"
import { Composer, EdgeNote, MadeChip, SendChoice } from "./composer"
import { ComposerSteps } from "./composer-steps"
import { useNow } from "./use-now"
import { useSendLift } from "./use-send-lift"
import { ThinkingCard, ThinkingMeter } from "./thinking-meter"
import { useDevice } from "./responsive"
import { FaceBar } from "./thread-bar"
import { keepPress } from "@/lib/send-lift"
import { chatNotice, chatRun } from "@/lib/provider-usage"
import { BOT_LEVEL, type Thinking } from "@/lib/thinking-level"
import { ApprovalCard, QuestionCard, QueuePausedCard } from "./docked-cards"
import { Hub, Toast } from "./hub"
import { PlusSheet } from "./sheets"
import { ChatUsageCard, UsageNote, UsageRing } from "./usage-chat"
import { CLAUDE_LOW, CLAUDE_OUT, CONTEXT, HOME, NOW } from "./usage-data"
import { Presence } from "./presence"

const noop = () => {}

/** What a board's box and its log know the one chat they share by. */
const STORY_CHAT = "story"

/** The accounts behind each state a chat's usage can be in. */
const ACCOUNTS = { room: HOME, low: CLAUDE_LOW, out: CLAUDE_OUT, moved: CLAUDE_OUT, silent: [] }

/** The prototype's voice: a press shows the waiting state and makes no network call. */
const STORY_VOICE = { speak: () => new Promise<Blob>(() => {}) }

const SUPER: Bot = {
  ...BOTS[0],
  id: "super",
  name: "Super agent",
  face: { ...BOTS[0].face, hue: 255 },
  members: THREE,
}

export function ChatLog({
  items,
  botName = "Hermes",
  bot = BOTS[0],
  earlier,
  away,
}: {
  items: ChatItem[]
  botName?: string
  bot?: Bot
  earlier?: boolean
  away?: boolean
}) {
  // The board's own clock: an age it draws is a distance back from now, so a story left open on a
  // desk for an hour still shows the moment it names rather than an hour older.
  const clock = useNow()
  const log = useRef<HTMLDivElement>(null)
  const sent = useMemo(
    () => items.flatMap((x, i) => (x.k === "me" ? [{ id: `story-${i}`, words: x.t }] : [])),
    [items],
  )
  useSendLift({ chat: STORY_CHAT, log, sent })
  const when = (item: { ago?: number }) => (item.ago === undefined ? undefined : clock - item.ago)
  return (
    <div
      ref={log}
      role="log"
      aria-live="polite"
      className="mx-auto flex max-w-[672px] flex-col gap-4"
    >
      {earlier && (
        <div className="flex shrink-0 justify-center">
          <span className="rounded-full bg-background/90 p-2 shadow-sm">
            <Spinner
              aria-label="Loading earlier messages"
              className="size-4 text-muted-foreground"
            />
          </span>
        </div>
      )}
      {items.map((x, i) => {
        switch (x.k) {
          case "day":
            return <DayLine key={i} label={x.t} news={x.news} />
          case "compaction":
            return <CompactionLine key={i} />
          case "account":
            return <AccountLine key={i} label={x.t} />
          case "me":
            return (
              <div key={i} data-row={`story-${i}`} className="contents">
                <MyBubble
                  text={x.t}
                  state={x.st}
                  at={when(x)}
                  botName={botName}
                  onAgain={() => {}}
                  onRemove={() => {}}
                />
              </div>
            )
          case "bot":
            return x.routine ? (
              <RoutineMessage
                key={i}
                text={x.t}
                by={x.by ? botById(x.by) : undefined}
                caret={x.caret}
                at={when(x)}
                thread={x.t}
                onThread={noop}
                routine={{ ...x.routine, onOpen: noop }}
              />
            ) : (
              <BotText
                key={i}
                text={x.t}
                by={x.by ? botById(x.by) : undefined}
                caret={x.caret}
                at={when(x)}
                thread={x.t}
                onThread={noop}
              />
            )
          case "work":
            return (
              <WorkRow
                key={i}
                title={x.title}
                sub={x.sub}
                added={x.added}
                removed={x.removed}
                steps={x.steps}
                done={x.done}
                defaultOpen={x.open}
              />
            )
          case "thread":
            return <ThreadCard key={i} title={x.t} sub={x.sub} />
          case "handoff":
            return <HandoffCard key={i} bot={botById(x.bot)} title={x.t} sub={x.sub} />
          case "wait":
            return <WaitLine key={i} text={x.t} />
          case "answer":
            return <AnswerLine key={i} text={x.t} deny={x.deny} />
          case "asked":
            return <AskedCard key={i} bot={bot} model={x.model} />
          case "stuck":
            return <StuckCard key={i} bot={bot} message={x.t} onOpen={noop} />
          case "browsing":
            return (
              <LiveTab key={i} name={bot.name} frame={x.frame} live onOpen={noop} onHold={noop} />
            )
          case "phoning":
            return (
              <LiveTab
                key={i}
                name={bot.name}
                pan={{ focus: x.focus }}
                frame={{ ...x.frame, title: "Phone", url: "" }}
                live
                onOpen={noop}
                onHold={noop}
              />
            )
          case "failed":
            return (
              <Failed
                key={i}
                id={`story-failed-${i}`}
                text={x.t}
                failureClass={x.failureClass}
                retryable={x.retryable}
                resetsAt={x.resetsIn === undefined ? undefined : clock + x.resetsIn}
                attempts={x.attempts}
                at={when(x)}
                onRetry={noop}
              />
            )
        }
      })}
      {away && <ScrollToEnd onClick={noop} />}
    </div>
  )
}

interface ChatScreenProps {
  start?: ChatStart
  bot?: Bot
}

export function ChatScreen({ start = "talk", bot: given }: ChatScreenProps) {
  const seed = chatSeed(start, (given ?? BOTS[0]).name)
  const base = given ?? BOTS[0]
  const bot: Bot = seed.superAgent
    ? SUPER
    : {
        ...base,
        presence: seed.offline ? "offline" : seed.dock ? "waiting" : seed.busy ? "busy" : "idle",
      }
  const [items, setItems] = useState(seed.items)
  const [busy, setBusy] = useState(!!seed.busy)
  const [dock, setDock] = useState(seed.dock)
  const [text, setText] = useState(seed.text ?? "")
  const [now, setNow] = useState(false)
  const [sheet, setSheet] = useState(seed.sheet)
  const device = useDevice()
  const calls = useCallPanel({ start: seed.call })
  const plusAnchor = useRef<HTMLButtonElement>(null)
  const [picks, setPicks] = useState(["Lint", "Tests"])
  const [page, setPage] = useState(1)
  const [toast, setToast] = useState("")
  const [thinking, setThinking] = useState<Thinking>(seed.sheet === "thinking" ? "high" : BOT_LEVEL)
  const usageAnchor = useRef<HTMLButtonElement>(null)
  const accounts = ACCOUNTS[seed.usage ?? "room"]
  const thinkingAnchor = useRef<HTMLButtonElement>(null)
  const [dismissed, setDismissed] = useState("")
  const run = chatRun(
    bot.id,
    accounts,
    seed.usage === "moved" ? { [bot.id]: ["openrouter"] } : {},
  )
  const notice = run && chatNotice(run, NOW)
  const name = bot.name
  const doing = busy ? (seed.doing ?? "Running a command") : undefined
  const pill = <LiveActivityPill line={doing ?? name} onOpen={doing ? noop : undefined} />
  const answered = (
    t: string,
    deny = false,
    reply = "Fixed. The packages are reinstalled and the app builds again. Nothing else changed.",
  ) => {
    setItems((xs) => [
      ...xs.filter((x) => x.k !== "wait"),
      { k: "answer", t, deny },
      {
        k: "bot",
        t: deny
          ? "Okay, I won’t run it. I can try a gentler fix that only reinstalls the one broken package. Should I?"
          : reply,
      },
    ])
    setDock(undefined)
  }
  const answerQuestion = (draft: string) => {
    setItems((xs) => [
      ...xs.filter((x) => x.k !== "wait"),
      { k: "asked", model: askedReceipt(picks, draft) },
      {
        k: "bot",
        t: "Done. The pull request is open, and the checks you picked are running.",
      },
    ])
    setDock(undefined)
  }
  const send = () => {
    const t = text.trim()
    keepPress(STORY_CHAT, t)
    setText("")
    if (seed.offline) return setItems((xs) => [...xs, { k: "me", t, st: "failed" }])
    if (busy && now) {
      setToast(`${name} heard you and carries on`)
      return setItems((xs) => [...xs, { k: "me", t, st: "steer" }])
    }
    setItems((xs) => [...xs, { k: "me", t, st: busy ? "queued" : "sent" }])
  }
  const edge = seed.offline ? (
    <EdgeNote>{name} is offline</EdgeNote>
  ) : busy && text.trim() ? (
    <SendChoice botName={name} now={now} onChange={setNow} />
  ) : notice && notice.key !== dismissed ? (
    <UsageNote
      notice={notice}
      onOpen={() => setSheet("usage")}
      onDismiss={() => setDismissed(notice.key)}
    />
  ) : seed.made && !busy ? (
    <MadeChip label={seed.made} />
  ) : null
  const docked =
    dock === "approval" ? (
      <ApprovalCard
        botName={name}
        plain="Delete the app’s packages and download them again"
        command="rm -rf node_modules && pnpm install"
        why="Asked because approvals are set to Manual and no saved approval for this chat or profile covers this."
        runsOn="device"
        boundary={{
          host: "device",
          availability: "verified",
          mounts: { scope: "device" },
          network: { policy: "unrestricted" },
        }}
        onAnswer={(a) =>
          answered(
            {
              no: "You didn’t allow it",
              once: "You allowed it once",
              chat: "You allowed it for this chat",
              always: "You always allow this command",
            }[a],
            a === "no",
          )
        }
      />
    ) : dock === "question" ? (
      page === 1 ? (
        <QuestionCard
          botName={name}
          page={1}
          pages={2}
          question="Which checks should run on it?"
          choices={["Lint", "Tests", "Build"]}
          multi
          picked={picks}
          onPick={(c) => setPicks((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]))}
          onNext={() => setPage(2)}
        />
      ) : (
        <QuestionCard
          botName={name}
          page={2}
          pages={2}
          question="Open it as a draft?"
          choices={["Yes, as a draft", "No, ready for review"]}
          onPick={(c) => answerQuestion(c)}
        />
      )
    ) : dock === "paused" ? (
      <QueuePausedCard
        rows={[
          {
            id: "lost_1",
            text: "summarise the open pull requests and what each one still needs",
            lost: true,
          },
          {
            id: "held_1",
            text: "check the merged ones too and add them to the weekly note",
            lost: false,
          },
        ]}
        onDiscard={async () => {
          setDock(undefined)
        }}
      />
    ) : (
      <Composer
        botName={name}
        value={text}
        onChange={setText}
        onSend={send}
        onStop={() => {
          setBusy(false)
          setToast("Stopped. Your next message starts fresh.")
        }}
        onPlus={() => setSheet(sheet === "plus" ? undefined : "plus")}
        plusAnchor={plusAnchor}
        plusOpen={sheet === "plus"}
        busy={busy}
        header={
          device === "phone" && seed.todos ? <ComposerSteps todos={seed.todos} live={busy} /> : undefined
        }
        edge={edge}
        tools={
          <>
            <UsageRing
              ref={usageAnchor}
              run={run}
              context={CONTEXT}
              open={sheet === "usage"}
              onOpen={() => setSheet(sheet === "usage" ? undefined : "usage")}
            />
            <ThinkingMeter
              ref={thinkingAnchor}
              level={thinking}
              open={sheet === "thinking"}
              onOpen={() => setSheet(sheet === "thinking" ? undefined : "thinking")}
            />
          </>
        }
      />
    )
  return (
    <Hub
      bot={bot}
      others={seed.superAgent ? 0 : 1}
      waiting={dock ? 1 : 0}
      activity={pill}
      head={
        device !== "phone" ? (
          <FaceBar>
            <div className="flex flex-col items-center">
              <FaceButton bot={bot} others={seed.superAgent ? 0 : 1} />
              {pill}
            </div>
          </FaceBar>
        ) : undefined
      }
      dock={docked}
      over={
        <>
          {sheet === "plus" && (
            <PlusSheet botName={name} anchor={plusAnchor} onClose={() => setSheet(undefined)} />
          )}
          <Presence>
            {sheet === "usage" && (
              <ChatUsageCard
                run={run}
                context={CONTEXT}
                now={NOW}
                anchor={usageAnchor}
                onClose={() => setSheet(undefined)}
              />
            )}
          </Presence>
          <Presence>
            {sheet === "thinking" && (
              <ThinkingCard
                level={thinking}
                own={BOT_LEVEL}
                anchor={thinkingAnchor}
                onPick={setThinking}
                onClose={() => setSheet(undefined)}
              />
            )}
          </Presence>
          {calls.node}
          {toast && <Toast>{toast}</Toast>}
        </>
      }
    >
      {seed.loading ? (
        <ChatSkeleton label="Reading this chat…" />
      ) : items.length === 0 ? (
        <StartEmpty bot={bot} />
      ) : (
        <>
          {calls.wrap(
            <VoiceProvider host={STORY_VOICE}>
              <ChatLog
                items={items}
                botName={name}
                bot={bot}
                earlier={seed.earlier}
                away={seed.away}
              />
            </VoiceProvider>,
          )}
          {busy && seed.word && (
            <div className="mx-auto mt-8 max-w-[672px]">
              <StatusLine look={seed.look ?? { state: "working" }} word={seed.word} />
            </div>
          )}
        </>
      )}
    </Hub>
  )
}
