import { useLiveQuery } from "dexie-react-hooks"
import {
  type ComponentProps,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"

import { Banner } from "@/components/banner"
import { VoiceProvider } from "@/components/chat/block-actions"
import { useBreakReminderEligibility } from "@/components/break-reminder-context"
import { AgentPopup } from "@/components/chat/agent-card"
import { ApprovalCard } from "@/components/chat/approval-card"
import { CODE_FACE, CodeFaceProvider } from "@/components/chat/code-face"
import { EmptyChatState } from "@/components/chat/empty-states"
import { Markdown } from "@/components/chat/markdown"
import { PointChips } from "@/components/chat/canvas-points"
import { MessageItem, SentAttachments } from "@/components/chat/message-item"
import {
  MessageState,
  MessageStateActions,
  MessageStateRemove,
} from "@/components/chat/message-state"
import { FollowAfterApproval, FollowOnSend } from "@/components/chat/follow"
import { useFirstRows } from "@/components/chat/first-rows"
import { HOST_WORK_MS } from "@/lib/freshness"
import { usePoll } from "@/lib/poll"
import { Compacted, ModelChange } from "@/components/chat/model-change"
import { QuestionCard } from "@/components/chat/question-card"
import { AskAgainContext } from "@/components/chat/session-cards"
import { LineRow } from "@/components/chat/status-line"
import { SubagentsSheet } from "@/components/chat/subagents"
import { Button } from "@/components/ui/button"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import { AgentsContext, runningAgents, type AgentsSource } from "@/lib/agents"
import { isBackgroundSafeRunActive } from "@/lib/break-reminders"
import { isPhoto } from "@/lib/attachment-caps"
import { BuildMark } from "@/components/chat/build-mark"
import { CheckReportView } from "@/components/chat/check-report"
import { chatFlow } from "@/lib/chat-flow"
import { markRequest } from "@/lib/request-text"
import { compactionMarks } from "@/lib/compactions"
import { clarifyWire, questionAt, questionsIn } from "@/lib/clarify"
import { db, type ApprovalChoice, type ClarifyQuestion, type Message } from "@/lib/db"
import type { DelegatedAgent } from "@/lib/hermes"
import { COLUMN, COMPOSER_SLOT, THREAD_GUTTER } from "@/lib/layout"
import { modelChanges } from "@/lib/model-changes"
import { useDraws } from "@/lib/openui-draws"
import { retryText } from "@/lib/retry-message"
import type { RepoRef } from "@/lib/workspace"
import { carriesCount } from "@/lib/thinking"
import { threadLineFor } from "@/lib/bar-line"
import { cn } from "@/lib/utils"

import { delegated } from "./agents"
import { messagesOf, heldMessage, messageParts, replyId } from "./messages"
import { ChatNextThread, type PromptProps, type ThreadViewProps } from "./page"
import { callable } from "./route"
import type { Waiting } from "./state"

/** The chat a view draws: a context, so the view is one component. */
const ChatOf = createContext<{
  chatId: string
  blank?: BlankView
  /** A project session, which draws the marks a chat does not (ADR 0087). */
  code?: boolean
}>({
  chatId: "",
})

const markId = (at: number) => `mark-${at}`

/** How many frames the focus waits for the scroller to know the mark before it gives up. */
const FOCUS_TRIES = 10

/** Once, so a turn landing after the focus leaves the reader where they are. */
function FocusMark({ id, drawn }: { id: string; drawn: boolean }) {
  const { scrollToMessage } = useMessageScroller()
  const scroll = useRef(scrollToMessage)
  scroll.current = scrollToMessage
  const landed = useRef(false)
  useEffect(() => {
    if (landed.current || !drawn) return
    let tries = 0
    let frame = 0
    // A frame later, so the thread's own opening scroll to its end lands first; and again while the
    // scroller has not registered the mark yet, which `scrollToMessage` answers with false.
    const attempt = () => {
      landed.current = scroll.current(id, { align: "start", behavior: "instant" })
      if (!landed.current && ++tries < FOCUS_TRIES) frame = requestAnimationFrame(attempt)
    }
    frame = requestAnimationFrame(attempt)
    return () => cancelAnimationFrame(frame)
  }, [id, drawn])
  return null
}

/** A project session not started yet: its bot and the repos it will work in, said in its place. */
export interface BlankView {
  botId?: string
  repos: RepoRef[]
}

/**
 * A chat-next thread drawn with the app's own rows (ADR 0110): each turn's request and reply through
 * `MessageItem`, its calls in the reply's tool groups and its delegations as the app's agent cards,
 * in the app's scroller, with the composer — or the prompt the run is held up on — pinned under it.
 */
export function AppThreadView({
  server,
  session,
  turns,
  streaming,
  agents,
  failure,
  firstReadOut,
  noTurns,
  marks,
  focusMark,
  older,
  origin,
  earlier,
  queue,
  unsent,
  waiting,
  inFlight,
  onLine,
  composer,
  stats,
  thinking,
  send,
}: ThreadViewProps) {
  const { chatId, blank, code } = useContext(ChatOf)
  const messages = useMemo(
    () => messagesOf(chatId, turns, { streaming, inFlight, stats, thinking, origin }),
    [chatId, turns, streaming, inFlight, stats, thinking, origin],
  )
  const held = useMemo(
    () => (unsent?.items ?? []).map((row) => heldMessage(chatId, row)),
    [unsent?.items, chatId],
  )
  // The send a card asks for is the latest one, behind an identity that never changes, so a streamed
  // flush never wakes the cards that hold it.
  const latestSend = useRef(send)
  useEffect(() => {
    latestSend.current = send
  })
  const ask = useCallback((text: string) => latestSend.current(text, []), [])
  const [retrying, setRetrying] = useState(false)
  // A turn whose request is in a page not read yet has nothing to send again, and neither has a
  // wake turn the host gave up on: it answers no message of the user's, so Retry would send nothing.
  const tip = turns.at(-1)
  const resendable = tip?.failed && (tip.user.trim() || tip.files?.length || tip.points?.length)
  const failedTurn = resendable && !tip.cut && !streaming && !waiting ? tip : undefined
  const retryId = failedTurn && replyId(chatId, origin + turns.length - 1)
  async function retry() {
    if (!failedTurn?.failed || retrying) return
    setRetrying(true)
    try {
      // The files are on the host already, so the message names their paths; a photo the host holds
      // goes as a file too — one the row's own hint named is the host's, which a send leaves out of
      // its markers unless it is made the message's own again.
      const files = (failedTurn.files ?? []).map(({ host: _host, ...file }) => ({
        ...file,
        id: file.path ?? file.name,
      }))
      // The points ride under the words, as the send that carried them wrote them: a retry re-asks
      // the same request, and the element it named is part of that request. The mentions ride there
      // for the same reason: the fold peeled their ids off the words the turn kept, so the session
      // the request named is only asked again if the retry writes the line back.
      const request = markRequest(
        {
          text: failedTurn.user,
          points: failedTurn.points ?? [],
          mentions: failedTurn.mentions ?? [],
        },
        files,
      )
      await latestSend.current(retryText(request), [], { retry: true })
    } finally {
      setRetrying(false)
    }
  }
  const [shown, setShown] = useState<DelegatedAgent>()
  const [sheet, setSheet] = useState(false)
  const config = useMemo(
    () => ({ baseUrl: server.server, apiKey: server.key }),
    [server.server, server.key],
  )
  const source = useMemo<AgentsSource>(
    () => ({ agents: agents.map(delegated), server: config, sessionId: session, onOpen: setShown }),
    [agents, config, session],
  )
  // The chat's own record, read once: beside the transcript the plugin recorded where its model
  // changed and where its context was compacted, which the dividers between the turns are drawn from.
  const chat = useLiveQuery(() => db.conversations.get(chatId), [chatId])
  const record = {
    changes: chat?.modelChanges,
    compactions: chat?.compactions,
    resolved: Boolean(chat?.resolvedAt),
    archived: Boolean(chat?.archived || chat?.discardedAt),
    blocked: Boolean(chat?.blocked),
  }
  // The break reminder counts only time the run carries on without the app: this screen follows
  // `/v1/runs` alone, so a streaming reply is one, until it waits on the user or its session closes.
  useBreakReminderEligibility(
    isBackgroundSafeRunActive({
      busy: streaming,
      runId: "run",
      awaitingApproval: Boolean(waiting),
      awaitingClarify: false,
      resolved: Boolean(record.resolved),
      archived: Boolean(record.archived),
      blocked: Boolean(record.blocked),
    }),
  )
  const profileId = chat?.profileId
  const profile = useLiveQuery(
    () => (profileId ? db.profiles.get(profileId) : undefined),
    [profileId],
  )
  // The interfaces a reply wrote draw as the app's own components, from what the thread holds.
  const draws = useDraws(messages, profile)
  const changes = useMemo(() => modelChanges(messages, record.changes), [messages, record.changes])
  const compacted = useMemo(
    () => compactionMarks(messages, record.compactions),
    [messages, record.compactions],
  )
  // What the chat draws: its messages, with a compaction's divider above the message it sits over,
  // and nothing else — a Main is drawn like any other chat.
  const flow = useMemo(
    () => chatFlow({ thread: messages, compacted, marks }),
    [messages, compacted, marks],
  )
  const { drawn, cut } = useFirstRows(chatId, flow, flow.length > 0)
  // A chat with nothing said, and nothing held for it — no message that didn't go, nothing queued, no
  // archive to offer — and whose read has answered, is offered its bot's greeting. One still being
  // read is not empty, since the greeting would say there is nothing here.
  const empty =
    !flow.length && !held.length && !queue?.items.length && !earlier && !streaming && !firstReadOut
  // The words a view says where it has no turn to draw, standing in the place the messages would:
  // the thread's own marks — a failure, a page above it still to be read, the archive — stay around
  // them rather than being replaced by the greeting a chat with nothing said wears.
  // A thread with no message to draw says what its view names for that, even where a mark stands in
  // the flow: a build that has been asked for a page has visits to mark and nothing said yet.
  const saysNothing = noTurns !== undefined && !messages.length
  const unstarted = Boolean(blank) && !messages.length && !streaming && !queue?.items.length
  // The one loader a thread has, over a thread held nowhere (ADR 0084). `flow` is what the thread
  // draws — messages and compaction dividers — so a thread the device holds any of is never loading.
  const loadingFresh = firstReadOut && !flow.length && !streaming && !unstarted
  const running = runningAgents(source.agents).length
  const last = messages.at(-1)
  const lastId = last?.id
  // The thread decides its one live row (ADR 0076): the last reply draws it in its own foot where
  // that reply draws a line at all, and everywhere else the thread draws it, once. `threadLineFor`
  // is the one producer both screens read, so the foot's facts cannot word one screen's line alone.
  const decided = useMemo(() => threadLineFor(messages, running, chatId), [messages, running, chatId])
  const holds = Boolean(last && carriesCount(last))
  const line = decided?.line
  // The seed the line's word is drawn from, as `LineRow` is given it below: the reply's own row where
  // the reply draws the line, else the chat's.
  const lineSeed = decided?.seed ?? chatId ?? ""
  // What a bar over this thread repeats: the words the thread's own row is showing, and the seed they
  // rotate from, so the two draw one word rather than two (ADR 0196). Said only when they change — a
  // streamed token rebuilds the reply's `Message`, and so this line, on every token, and a screen's
  // bar has no reason to render for a word that has not moved.
  const said = useRef<string>(undefined)
  useEffect(() => {
    if (!onLine) return
    const decided = line?.text ? line : undefined
    const key = decided ? `${lineSeed}\n${decided.text}` : ""
    if (said.current === key) return
    said.current = key
    onLine(decided && { line: decided, seed: lineSeed })
  }, [line, lineSeed, onLine])
  // A view that goes takes its word with it, as the away words do: the route draws one bar for
  // whichever chat follows.
  useEffect(() => () => onLine?.(undefined), [onLine])
  // Stable, so a reply's own memo holds: a fresh callback would redraw every row on every token.
  const showSubagents = useCallback(() => setSheet(true), [])

  return (
    <AskAgainContext.Provider value={ask}>
      <div className="flex min-h-0 flex-1 flex-col">
        {unstarted && blank ? (
          <EmptyChatState
            botId={blank.botId}
            configured
            session={{ repos: blank.repos }}
            id={chatId}
          />
        ) : empty && !saysNothing ? (
          <EmptyChatState botId={profile?.botId} configured={callable(profile)} id={chatId} />
        ) : loadingFresh ? (
          <div className="flex min-h-0 flex-1 items-center justify-center" data-loading-fresh>
            <Spinner className="size-6 text-primary" />
          </div>
        ) : (
          <MessageScrollerProvider autoScroll defaultScrollPosition="end">
            <MessageScroller className="flex-1">
              <MessageScrollerViewport aria-label="Messages">
                {focusMark !== undefined ? (
                  <FocusMark
                    id={markId(focusMark)}
                    drawn={drawn.some((one) => one.kind === "mark" && one.at === focusMark)}
                  />
                ) : null}
                <MessageScrollerContent
                  className={cn("w-full gap-6 pt-32 pb-6", THREAD_GUTTER, cut && "justify-end")}
                >
                  {failure !== undefined && !held.length && (
                    <div className={COLUMN} role="alert">
                      <Banner tone="error">{failure || "Something went wrong."}</Banner>
                    </div>
                  )}
                  {earlier && (
                    <div className="flex shrink-0 justify-center">
                      <Button
                        data-earlier
                        variant="ghost"
                        size="sm"
                        disabled={earlier.state === "reading"}
                        onClick={earlier.load}
                      >
                        {earlier.state === "reading" ? (
                          <Spinner className="size-4" />
                        ) : earlier.state === "failed" ? (
                          "Couldn't load earlier messages. Try again"
                        ) : (
                          "Earlier messages"
                        )}
                      </Button>
                    </div>
                  )}
                  {saysNothing ? noTurns : null}
                  <VoiceProvider host={config}>
                    <AgentsContext.Provider value={source}>
                    {drawn.map((entry) => {
                      if (entry.kind === "compaction")
                        return (
                          <Compacted key={`compaction-${entry.at}`} compaction={entry.compaction} />
                        )
                      if (entry.kind === "mark")
                        return (
                          <MessageScrollerItem
                            key={`mark-${entry.at}-${entry.words}`}
                            messageId={markId(entry.at)}
                          >
                            <BuildMark
                              words={entry.words}
                              {...(entry.flag ? { flag: entry.flag } : {})}
                            />
                          </MessageScrollerItem>
                        )
                      const message = entry.message
                      if (message.checkReport)
                        return (
                          <MessageScrollerItem key={message.id} messageId={message.id}>
                            <CheckReportView report={message.checkReport} conversationId={chatId} />
                          </MessageScrollerItem>
                        )
                      // A model change is a project session's mark; a chat draws none (ADR 0087).
                      const change = code ? changes.get(message.id) : undefined
                      return (
                        <MessageScrollerItem key={message.id} messageId={message.id}>
                          {change && <ModelChange model={change} />}
                          <MessageItem
                            message={message}
                            // Only a row that draws a seam reads these: a new array on every
                            // conversation write would wake every row's memo.
                            compactions={message.seams?.length ? record.compactions : undefined}
                            replaced={message.seams?.length ? compacted.replaced : undefined}
                            blocks={draws.get(message.id)}
                            showStats
                            busy={streaming}
                            subagents={message.id === lastId ? running : undefined}
                            onShowSubagents={showSubagents}
                            line={message.id === lastId && holds ? line : undefined}
                            retry={
                              message.id === retryId
                                ? { onClick: () => void retry(), disabled: retrying }
                                : undefined
                            }
                          />
                        </MessageScrollerItem>
                      )
                    })}
                    {!holds && line && (
                      <div className={COLUMN}>
                        <LineRow line={line} count={running} onOpen={showSubagents} seed={chatId} />
                      </div>
                    )}
                  </AgentsContext.Provider>
                  </VoiceProvider>
                  {held.map((message) => (
                    <MessageScrollerItem key={message.id} messageId={message.id}>
                      <div data-unsent>
                        <MessageItem
                          message={message}
                          showStats={false}
                          actions={unsent}
                          reason={failure}
                        />
                      </div>
                    </MessageScrollerItem>
                  ))}
                  {queue?.items.map((item) => {
                    // The queue holds the message as it was sent: its words, then the markers the
                    // model reads — the points among them, as chips over the bubble.
                    const held = messageParts(item.text)
                    return (
                      <div
                        key={item.id}
                        data-queued
                        className={cn(COLUMN, "flex flex-col items-end gap-1")}
                      >
                        <PointChips points={held.points} />
                        {item.files.length > 0 && (
                          <SentAttachments
                            conversationId={chatId}
                            attachments={item.files.map((file, at) => ({
                              id: `queued-${item.id}-${at}`,
                              ...file,
                              image: isPhoto(file.type),
                            }))}
                            dim
                          />
                        )}
                        <div className="flex w-full min-w-0 items-center justify-end gap-1.5">
                          {/* Taking it back is the cross at the message's left, centred against the
                              bubble; a row the plugin has not answered yet has nothing to act on. */}
                          {!item.pending && (
                            <MessageStateRemove onClick={() => queue.act(item.id, "remove")} />
                          )}
                          {held.text && (
                            <div className="max-w-[85%] rounded-3xl bg-muted px-4 py-2.5 whitespace-pre-wrap opacity-60">
                              <Markdown tone="fill">{held.text}</Markdown>
                            </div>
                          )}
                        </div>
                        <MessageState kind="queued" reason={item.error} className="pt-1">
                          {!item.pending && (queue.paused || item.error) ? (
                            <MessageStateActions
                              send={{ label: "Send now" }}
                              onSend={() => queue.act(item.id, "send")}
                            />
                          ) : null}
                        </MessageState>
                      </div>
                    )
                  })}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              {/* Over the scroller rather than in its flow: a row added or taken away at the top of the
                  content would move the thread, and this one is there only while pages are read. */}
              {older && (
                <div
                  data-older={older.state}
                  role="status"
                  className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center"
                >
                  {older.state === "reading" ? (
                    <span className="rounded-full bg-background/90 p-2 shadow-sm">
                      <Spinner className="size-4" />
                      <span className="sr-only">Loading earlier messages</span>
                    </span>
                  ) : (
                    <Button
                      data-older-retry
                      variant="secondary"
                      size="sm"
                      className="pointer-events-auto"
                      onClick={older.retry}
                    >
                      Couldn't load earlier messages. Try again
                    </Button>
                  )}
                </div>
              )}
              <MessageScrollerButton />
              <FollowAfterApproval pending={Boolean(waiting)} />
              <FollowOnSend
                lastUserId={messages.findLast((message) => message.role === "user")?.id}
              />
            </MessageScroller>
          </MessageScrollerProvider>
        )}
        <div data-slot="composer-slot" data-toast-above className={COMPOSER_SLOT}>
          {waiting ? <div className={COLUMN}>{waiting}</div> : composer}
        </div>
        <AgentPopup
          agent={shown}
          server={config}
          open={Boolean(shown)}
          onOpenChange={(open) => !open && setShown(undefined)}
        />
        <SubagentsSheet open={sheet} onOpenChange={setSheet} source={source} />
      </div>
    </AskAgainContext.Provider>
  )
}

const APPROVAL_CHOICES: ApprovalChoice[] = ["once", "session", "always", "deny"]

type QuestionWait = Extract<Waiting, { kind: "question" }>

/** The questions a wait draws: the call's own where the thread read them, else the one it names. */
const drawnFor = (waiting: QuestionWait, questions?: ClarifyQuestion[]): ClarifyQuestion[] =>
  questions && questionAt(questions, waiting.question) >= 0
    ? questions
    : questionsIn([
        {
          id: waiting.promptId,
          question: waiting.question,
          choices: waiting.choices,
          multi_select: waiting.multiSelect,
        },
      ])

/**
 * The prompt a run is held up on, drawn as the app draws one everywhere: the approval card with the
 * tool that asked and every choice the host offers, and the question card with its choices and an
 * Other. The cards read a message, so the wait is dressed as the reply it interrupts, and an answer
 * goes where chat-next sends it rather than through the old engine.
 */
/** What the card says when the plugin holds no answers for the run it was handed them for. */
const HANDED_LOST = "Your answers stopped going in. Answer the rest here."

export function AppPrompt({
  waiting,
  questions: read,
  answer,
  asker,
  held,
  taken,
  onTaken,
  handOver,
  readHanded,
}: PromptProps) {
  // While the plugin holds the call's answers, its own account says whether it still does: a hold it
  // let go hands the card back to the reader with its reason, and a host restarted since holds none.
  const [stopped, setStopped] = useState<{ reason: string }>()
  usePoll(
    async (signal) => {
      const account = await readHanded?.(signal)
      if (!account || signal.aborted) return
      if (account.state === "stopped" || account.state === "none")
        setStopped({ reason: account.reason ?? HANDED_LOST })
    },
    HOST_WORK_MS,
    [],
    { active: Boolean(taken?.handed && readHanded), immediate: false },
  )
  const message = useMemo((): Message => {
    const base = {
      id: `prompt-${waiting.promptId}`,
      conversationId: "",
      role: "assistant" as const,
      content: "",
      status: "streaming" as const,
      createdAt: 0,
    }
    if (waiting.kind === "approval")
      return {
        ...base,
        approval: {
          runId: waiting.run,
          command: waiting.command,
          ...(waiting.description ? { description: waiting.description } : {}),
          choices: waiting.choices.filter((choice): choice is ApprovalChoice =>
            APPROVAL_CHOICES.includes(choice as ApprovalChoice),
          ),
        },
        ...(asker
          ? {
              tools: [
                {
                  toolCallId: "asker",
                  tool: asker,
                  label: "",
                  status: "running" as const,
                  startedAt: 0,
                  contentOffset: 0,
                },
              ],
            }
          : {}),
      }
    return {
      ...base,
      clarify: {
        runId: waiting.run,
        clarifyId: waiting.promptId,
        questions: drawnFor(waiting, read),
      },
    }
  }, [waiting, read, asker])
  if (waiting.kind === "approval") return <ApprovalCard message={message} onAnswer={answer} />
  const drawn = message.clarify?.questions ?? []
  const askedId = drawn[questionAt(drawn, waiting.question)]?.id ?? "q0"
  return (
    <QuestionCard
      message={message}
      askedId={askedId}
      held={held}
      taken={taken}
      onTaken={onTaken}
      onAnswer={(answers) => answer(clarifyWire(answers[askedId] ?? null))}
      onHandOver={handOver}
      stopped={stopped}
    />
  )
}

/** The thread as a chat opens it in the app: chat-next, drawn with the app's rows. */
export function AppChatNextThread({
  chatId,
  blank,
  code,
  View = AppThreadView,
  ...props
}: ComponentProps<typeof ChatNextThread> & {
  chatId: string
  blank?: BlankView
  /** A code session: what is said in it reads in the code face. */
  code?: boolean
}) {
  // Held by its fields, so a parent's render that changes nothing about what is drawn draws nothing
  // again.
  const blankKey = blank ? JSON.stringify(blank) : ""
  const session = Boolean(code)
  const chat = useMemo(
    () => ({
      chatId,
      blank: blankKey ? (JSON.parse(blankKey) as BlankView) : undefined,
      code: session,
    }),
    [chatId, blankKey, session],
  )
  return (
    <CodeFaceProvider value={code ? CODE_FACE : undefined}>
      <ChatOf.Provider value={chat}>
        <ChatNextThread {...props} chatId={chatId} View={View} Prompt={AppPrompt} />
      </ChatOf.Provider>
    </CodeFaceProvider>
  )
}
