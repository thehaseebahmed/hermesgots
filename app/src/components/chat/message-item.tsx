import { Fragment, Suspense, lazy, memo, useMemo, type ReactNode } from "react"
import { RotateCcwIcon, SendHorizontalIcon } from "lucide-react"

import { ApprovalCard } from "@/components/chat/approval-card"
import { BlockActions } from "@/components/chat/block-actions"
import { attachmentUrl } from "@/lib/attachment-url"
import { MediaItems, type MediaItem } from "@/components/chat/media-gallery"
import { Markdown } from "@/components/chat/markdown"
import { PointChips } from "@/components/chat/canvas-points"
import { UserBubble } from "@/components/chat/user-bubble"
import { AgentCards } from "@/components/chat/agent-card"
import { MediaTag } from "@/components/chat/media-image"
import { Compacted } from "@/components/chat/model-change"
import { ClarifyCard, PlanApprovedCard, useThreadRefusal } from "@/components/chat/session-cards"
import { VaultUnlockCard } from "@/components/chat/vault-unlock-card"
import { asksForUnlock } from "@/lib/vault-unlock"
import { LineRow } from "@/components/chat/status-line"
import { ToolGroup } from "@/components/chat/tool-group"
import { ReminderRow } from "@/components/chat/reminder-row"
import { useRemindersShown } from "@/components/chat/use-reminders-shown"
import {
  MessageState,
  MessageStateActions,
  MessageStateRemove,
  MessageStateRetry,
} from "@/components/chat/message-state"
import { Message as MessageRow, MessageContent } from "@/components/ui/message"
import { spawnedAgent } from "@/lib/spawn"
import { openAttachment } from "@/lib/attachments"
import { steerWords } from "@/lib/attachment-text"
import { removeQueued, sendQueued } from "@/lib/chat"
import type { Attachment, Message, ProgressReminder, ToolEvent } from "@/lib/db"
import { compactionOf } from "@/lib/compactions"
import type { Compaction } from "@/lib/hermes"
import type { FootLine } from "@/lib/thinking"
import { formatCount, formatDuration, replyActivity } from "@/lib/format"
import { COLUMN, REPLY_EDGE, REPLY_INSET, REPLY_TEXT } from "@/lib/layout"
import { drawnCell, mediaKind, type MediaCell } from "@/lib/media-kind"
import { mediaImages } from "@/lib/media-parts"
import { attachmentSources, mediaRead, useMediaSources } from "@/lib/media-source"
import { mediaStage } from "@/lib/media-stage"
import { openuiParts } from "@/lib/openui-block.ts"
import type { InterfaceDraw, ThreadBlock } from "@/lib/openui-thread.ts"
import { statusLineOf, thinkingRows, type RunPart } from "@/lib/thinking"
import { useShowThoughts } from "@/lib/show-thoughts"
import { cn } from "@/lib/utils"
import { useReveal } from "@/lib/reveal"
import { isPlanApproval } from "@/lib/workspace"

const OpenUIBlock = lazy(() => import("@/components/openui/openui-block"))

type RowBlock = {
  at: number
  end: number
  source: string
  id?: string
  open: boolean
  streaming: boolean
  draw: InterfaceDraw["kind"]
}

type Part =
  | { kind: "text"; at: number; text: string }
  | { kind: "media"; at: number; paths: string[] }
  | { kind: "openui"; at: number; block: RowBlock }
  /** A row of work: the calls it groups, and the thinking that fell among them (ADR 0202). */
  | { kind: "tools"; tools: ToolEvent[]; runs: RunPart[] }
  /** A reminder's note, drawn as a row of its own: never part of the group beside it (ADR 0068). */
  | { kind: "reminder"; reminder: ProgressReminder }
  | { kind: "clarify"; tool: ToolEvent }
  | { kind: "agent"; tool: ToolEvent }
  | { kind: "vault"; tool: ToolEvent }

/** One stretch of a reply: the text between breaks, and the calls started inside it. */
type Segment = { start: number; end: number; tools: ToolEvent[] }

/** A segment with no run of its own, so a reply that never thought allocates nothing. */
const NO_RUNS: RunPart[] = []

function rowBlocks(content: string, blocks: ThreadBlock[] | undefined, streaming: boolean) {
  const parts = openuiParts(content)
  const spans: RowBlock[] = []
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (part.kind !== "openui") continue
    const draw = blocks?.find((block) => block.at === part.at)?.draw
    if (!draw) continue
    const span: RowBlock = {
      at: part.at,
      end: parts[i + 1]?.at ?? content.length,
      source: draw.kind === "interface" ? draw.source : part.source,
      open: part.open,
      streaming,
      draw: draw.kind,
    }
    if (part.id !== undefined) span.id = part.id
    spans.push(span)
  }
  return spans
}

/**
 * The segment a run's row belongs to: the one holding the call it follows — or, for a call this
 * thread doesn't draw as a tool row (a question asked as a form), the one that held it.
 */
function segmentOf(part: RunPart, segments: Segment[], tools: ToolEvent[]) {
  const afterToolId = part.afterToolId
  if (!afterToolId) return 0
  const found = segments.findIndex((segment) =>
    segment.tools.some((tool) => tool.toolCallId === afterToolId),
  )
  if (found >= 0) return found
  const at = tools.find((tool) => tool.toolCallId === afterToolId)?.contentOffset ?? 0
  const held = segments.findLastIndex((segment) => at >= segment.start)
  return Math.max(0, held)
}

/**
 * A work row and the row after it are one unit, so the upper of the two drops the space the reply
 * puts under it — see `PARTS` for why that is enough.
 */
/**
 * A work row's React key: the thing that opened it. A row that starts with thinking is keyed by
 * that stretch, and one that starts with a call by the call — whichever lands second joins the row
 * instead of remounting it, which is what would shut a sheet the reader had opened (ADR 0202).
 */
function rowKey(part: Extract<Part, { kind: "tools" }>) {
  const [run] = part.runs
  const [call] = part.tools
  if (run && (!call || run.afterToolId !== call.toolCallId)) return run.key
  return call?.toolCallId ?? run?.key ?? "work"
}

function huggingWork(part: Part, next: Part | undefined) {
  const work = (one: Part | undefined) => one?.kind === "tools" || one?.kind === "reminder"
  return work(part) && work(next) ? "mb-0" : undefined
}

/**
 * Interleaves a slice of the reply (starting at `start`) with the tools run during it. A clarify
 * call is a card of its own (its question and the answer) rather than a tool row, so is a
 * delegation (the agent it started), and the media a reply sends together — only whitespace between
 * their `MEDIA:<path>` tags — are one part, which draws as one Gallery.
 *
 * A group of calls carries the thinking that fell among them, so the row it draws opens on what it
 * thought and what it ran, in the order both happened (ADR 0202). A thought never ends the group: the
 * next call joins the same row whatever thinking fell between them, and the row's list is where a
 * thought reads between the calls it came between (ADR 0205).
 */
function toParts(
  content: string,
  tools: ToolEvent[],
  start: number,
  spans: RowBlock[],
  runs: RunPart[],
  reminders: ProgressReminder[],
  callsBefore: number,
  unlockCall?: ToolEvent,
): { parts: Part[]; placed: Set<string> } {
  const end = start + content.length
  const parts: Part[] = []
  let cursor = start
  // The runs by the call each one followed, and the ones that opened the reply, which the first row
  // of the segment holds.
  const byCall = new Map<string, RunPart[]>()
  for (const run of runs) {
    const id = run.afterToolId
    if (!id) continue
    const held = byCall.get(id)
    if (held) held.push(run)
    else byCall.set(id, [run])
  }
  const top = runs.filter((run) => !run.afterToolId)
  // Every run this segment has given a home, so none is lost and none is drawn twice.
  const given = new Set<string>()
  const place = (held: RunPart[]) => {
    for (const run of held) given.add(run.key)
    return held
  }
  let opened = false
  const emit = (from: number, to: number) => {
    const text = content.slice(from - start, to - start)
    if (!text.trim()) return
    for (const part of mediaImages(text)) {
      if (part.kind === "text") {
        if (part.text.trim()) parts.push({ kind: "text", at: from + part.at, text: part.text })
      } else parts.push({ kind: "media", at: from + part.at, paths: part.paths })
    }
  }
  const pushText = (to: number) => {
    let from = cursor
    for (const span of spans) {
      if (span.end <= from || span.at >= to) continue
      if (span.at > from) emit(from, Math.min(span.at, to))
      if (span.at >= from && span.at >= start && span.at < end)
        parts.push({ kind: "openui", at: span.at, block: span })
      from = Math.max(from, Math.min(span.end, to))
    }
    if (to > from) emit(from, to)
    cursor = to
  }
  // Calls and reminders in the order they happened. `order` is the number of calls drawn before the
  // item; a reminder at the same number as a call stands before it, which is where the refused call
  // was. A reminder never joins a run of calls, so the group beside it counts only what ran.
  type Placed =
    | { at: number; order: number; kind: "tool"; tool: ToolEvent }
    | { at: number; order: number; kind: "reminder"; reminder: ProgressReminder }
  const placed: Placed[] = [
    ...tools.map((tool, index): Placed => ({
      at: tool.contentOffset ?? 0,
      order: callsBefore + index,
      kind: "tool",
      tool,
    })),
    ...reminders.map((reminder): Placed => ({
      at: reminder.contentOffset,
      order: reminder.toolsBefore,
      kind: "reminder",
      reminder,
    })),
  ].sort(
    (a, b) =>
      a.at - b.at || a.order - b.order || (a.kind === b.kind ? 0 : a.kind === "reminder" ? -1 : 1),
  )
  for (const entry of placed) {
    let at = entry.kind === "tool" ? (entry.tool.contentOffset ?? cursor) : entry.at
    for (const span of spans) if (at >= span.at && at < span.end) at = Math.min(span.end, end)
    if (at > cursor) pushText(at)
    if (entry.kind === "reminder") {
      parts.push({ kind: "reminder", reminder: entry.reminder })
      continue
    }
    const { tool } = entry
    // A card draws in place of a call's row, so the thinking that call broke is drawn behind the
    // card instead: a row of its own, where the card leaves the reader (ADR 0202).
    const card: "clarify" | "agent" | undefined =
      tool.tool === "clarify" ? "clarify" : spawnedAgent(tool) ? "agent" : undefined
    if (card) parts.push({ kind: card, tool })
    if (card) {
      const after = byCall.get(tool.toolCallId)
      if (after?.length) parts.push({ kind: "tools", tools: [], runs: place(after) })
    } else {
      const held = parts.at(-1)
      // A row that holds only thinking never takes the next call; one that holds calls takes it
      // however much thinking fell since its last.
      const open = held?.kind === "tools" && held.tools.length > 0 ? held : undefined
      const group = open ?? { kind: "tools", tools: [], runs: opened ? [] : place(top) }
      if (!open) {
        opened = true
        parts.push(group)
      }
      group.tools.push(tool)
      for (const run of byCall.get(tool.toolCallId) ?? []) group.runs.push(run)
      place(group.runs)
    }
    // One card a reply, under its first call that asked, whichever segment that call is in.
    if (tool === unlockCall) parts.push({ kind: "vault", tool })
  }
  if (cursor < end) pushText(end)
  return { parts, placed: given }
}

function Stats({ message }: { message: Message }) {
  const stats = message.stats
  if (!stats) return null
  return (
    <div
      data-slot="stats"
      className={cn(REPLY_INSET, "text-xs text-muted-foreground/80 tabular-nums")}
    >
      {stats.estimated ? "~" : ""}
      {formatCount(stats.tokens)} tokens
      {stats.tokensPerSecond !== undefined &&
        ` · ${formatCount(stats.tokensPerSecond)} tok/s`} · {formatDuration(stats.durationMs)}
    </div>
  )
}

/**
 * A sent message's media: every file the message carries, drawn from the URL the host signs for it.
 * A photo, a clip or a recording always keeps its cell — a skeleton until its URL is in, a plain
 * face with a retry after a read that failed — and only a file the Previewer can't show is a row.
 * A kind the host has no copy of is drawn as nothing at all.
 */
export function SentAttachments({
  conversationId,
  attachments,
  dim,
}: {
  conversationId: string
  attachments: Attachment[]
  dim: boolean
}) {
  const { states, retry, renew, server } = useMediaSources(
    conversationId,
    attachmentSources(attachments),
  )
  const state = (attachment: Attachment) => states.get(attachment.id)
  // The host's URL is what a file draws from; the bytes this device holds are the fallback for one
  // the host has no copy of — a path it has never been given, or one it answered nothing for.
  const srcOf = (attachment: Attachment) => {
    const url = mediaRead(state(attachment))?.url
    if (url) return url
    const gone = state(attachment)?.status === "undrawable"
    if (!gone && attachment.path) return undefined
    return attachment.blob ? attachmentUrl(attachment) : undefined
  }
  const note = (attachment: Attachment) => {
    const one = state(attachment)
    return one?.status === "failed" ? one.note : undefined
  }
  // A picture the host has not saved yet and this device holds no bytes of — the message that went
  // before its upload answered — keeps its place with a skeleton, rather than being drawn as nothing.
  const arriving = (attachment: Attachment) =>
    !attachment.path && !attachment.blob && Boolean(attachment.image)
  const item = (attachment: Attachment, cell: MediaCell): MediaItem => ({
    key: attachment.id,
    kind: mediaKind(attachment.type, attachment.name),
    cell,
    name: attachment.name,
    type: attachment.type,
    size: attachment.size,
    path: attachment.path,
    src: srcOf(attachment),
    state: arriving(attachment) ? "reading" : mediaStage(state(attachment)),
    note: note(attachment),
  })
  // A message the host answered nothing for is not drawn; one this device holds the bytes of is,
  // from those bytes, so a file that never reached the host is still the reader's own.
  const drawn = attachments.filter(
    (attachment) =>
      drawnCell(attachment.type, attachment.name) === "file" ||
      attachment.blob !== undefined ||
      arriving(attachment) ||
      state(attachment)?.status !== "undrawable",
  )
  const download = (one: MediaItem) => {
    const attachment = attachments.find((it) => it.id === one.key)
    if (attachment) void openAttachment(conversationId, { ...attachment, src: one.src })
  }
  return (
    <div className={cn("flex w-full max-w-full flex-col items-end gap-2", dim && "opacity-60")}>
      <MediaItems
        items={drawn.map((attachment) =>
          item(attachment, drawnCell(attachment.type, attachment.name)),
        )}
        server={server}
        align="end"
        onDownload={download}
        onRetry={(one) => retry(one.key)}
        onRefresh={(one) => renew(one.key)}
      />
    </div>
  )
}

/** Something the user steered the reply with, where it reached the agent. */
function SteerBubble({
  conversationId,
  text,
  attachments,
}: {
  conversationId: string
  text: string
  attachments?: Attachment[]
}) {
  const said = steerWords(text)
  return (
    <MessageRow align="end" className={COLUMN}>
      <MessageContent className="items-end gap-1">
        {attachments?.length ? (
          <SentAttachments conversationId={conversationId} attachments={attachments} dim />
        ) : null}
        <UserBubble>{said}</UserBubble>
      </MessageContent>
    </MessageRow>
  )
}

/**
 * Under a queued message: it goes on its own, or waits for a Send once the queue is paused. Taking it
 * back is not a word here — it is the cross beside the bubble, in the row above.
 */
function QueuedLabel({ message, paused }: { message: Message; paused: boolean }) {
  const refusal = useThreadRefusal()
  return (
    <MessageState kind="queued" reason={message.statusText} className="pt-1">
      {paused ? (
        <MessageStateActions
          send={{ label: "Send now", icon: <SendHorizontalIcon data-icon="inline-start" /> }}
          onSend={() => void refusal.write("send your message", () => sendQueued(message))}
        />
      ) : null}
    </MessageState>
  )
}

/**
 * Under a message whose send failed: it didn't go, why, and the two things the reader can do with it.
 * The bubble stays dim, and the reason is the screen's own account of the failure where it has one —
 * the host's words where it refused the send, the app's where nothing answered — so the row says
 * everything and nothing above the thread repeats it.
 */
function FailedActions({
  message,
  actions,
  reason,
}: {
  message: Message
  actions?: { retry: (id: string) => void; cancel: (id: string) => void }
  reason?: string
}) {
  const refusal = useThreadRefusal()
  return (
    <MessageState kind="notSent" reason={reason} className="pt-6">
      <MessageStateActions
        send={{ label: "Retry", icon: <RotateCcwIcon data-icon="inline-start" /> }}
        onSend={() => {
          if (actions) return actions.retry(message.id)
          void refusal.write("send your message", () => sendQueued(message))
        }}
        onRemove={() => {
          if (actions) return actions.cancel(message.id)
          void refusal.write("remove your message", () => removeQueued(message))
        }}
      />
    </MessageState>
  )
}

interface MessageItemProps {
  message: Message
  showStats: boolean
  /** What the thread's interface fold drew for this reply's blocks, by their offsets. */
  blocks?: ThreadBlock[]
  /** Whether a reply is streaming in this chat, so queued messages know they'll go on their own. */
  busy?: boolean
  subagents?: number
  onShowSubagents?: () => void
  /** Whether this row draws the count beside its activity words, rather than leaving it to the foot. */
  subagentsInline?: boolean
  /**
   * What the thread decided this reply's line says, where the thread decides it (chat-next, ADR
   * 0076). Absent, the reply decides for itself from its own row; `null`, it is told to draw none.
   */
  line?: FootLine | null
  /** The host's record of this chat's compactions, which says how full the context was at each. */
  compactions?: Compaction[]
  /**
   * The seams whose divider another one in its gap replaces, or which have nothing drawn on one side
   * of them: the reply draws no break for these (`replaced` from `compactionMarks`).
   */
  replaced?: ReadonlySet<string>
  /**
   * What Retry and Cancel do for a message that didn't go — one object, so a row is never half
   * wired. A screen with its own send (chat-next) hands its own two in; every other row keeps the
   * current screen's.
   */
  actions?: { retry: (id: string) => void; cancel: (id: string) => void }
  /**
   * Why a send this device kept did not go, where the screen knows and the message does not: the
   * chat's own account of the failure, drawn on the row rather than above the thread.
   */
  reason?: string
  /** How this reply is asked again, where the screen offers it: on the failure's own line. */
  retry?: { onClick: () => void; disabled?: boolean }
}

/**
 * One message in a thread, drawn the same way wherever it is: the agent's reply sits on the page,
 * with no bubble and no picture, and only the user's own message wears a bubble — with the pictures
 * gone, that bubble is the cue for who spoke.
 */
export const MessageItem = memo(function MessageItem({
  message,
  showStats,
  blocks,
  busy,
  subagents,
  onShowSubagents,
  subagentsInline,
  line,
  reason,
  retry,
  compactions,
  replaced,
  actions,
}: MessageItemProps) {
  const remindersShown = useRemindersShown(Boolean(message.reminders?.length))
  // Asked for at the top, not inside the branch that draws a user's message: a hook called under a
  // condition changes the order of every hook below it between renders.
  const refusal = useThreadRefusal()
  const spans = useMemo(
    () => rowBlocks(message.content, blocks, message.status === "streaming"),
    [message.content, blocks, message.status],
  )
  // Replies type out a word at a time, however Hermes delivers them, and anything drawn after a
  // reply's words waits for them (ADR 0203).
  const content = useReveal(message.role === "assistant" ? message.content : "")
  const revealing = content.length < message.content.length && message.role === "assistant"
  // Folded into rows once per change: a streaming reply redraws many times a second as its text is
  // revealed, and none of that moves a run or opens one.
  const storedRuns = message.reasoningRuns
  const storedReasoning = message.reasoning
  const storedTools = message.tools
  const storedContent = message.content
  const storedStatusText = message.statusText
  // The turn's own state, read once: a reply waiting on the reader is not at work, so the row above
  // it stands down and its line stands whole, with no loader.
  const approval = message.approval
  const awaitingApproval = Boolean(approval && !approval.resolved)
  const awaitingClarify = Boolean(message.clarify && !message.clarify.resolved)
  const waiting = awaitingApproval || awaitingClarify
  const thinking: RunPart[] = useMemo(
    () =>
      thinkingRows({
        reasoningRuns: storedRuns,
        reasoning: storedReasoning,
        content: storedContent,
        status: message.status,
        statusText: storedStatusText,
        waiting,
        tools: storedTools,
      }),
    [
      storedRuns,
      storedReasoning,
      storedTools,
      storedContent,
      storedStatusText,
      waiting,
      message.status,
    ],
  )
  // Whether the working-out reads at all. Off — and while the settings row has not answered — it is
  // hidden everywhere it would be: the sheet's list, and the row that would hold nothing but
  // thinking, which is then not drawn at all, so the status line says the turn is thinking instead
  // (ADR 0206).
  const showThoughts = useShowThoughts() === true
  // The turn failed: a user message whose send never got there, or a reply that errored instead of
  // answering. The one kept in the thread waits to be sent again; the other says so plainly.
  const failed = message.status === "error"

  if (message.role === "user") {
    if (isPlanApproval(message.content)) return <PlanApprovedCard />
    const queued = message.status === "queued"
    // A message this device is still holding, waiting its turn or waiting to be sent again, wears the
    // same dimmed bubble: one cue for "not through yet", whether the queue holds it or the send failed.
    const dim = queued || failed
    // The plugin starts a host-queued message itself, so it only waits for a Send when paused.
    const paused = message.hostQueued ? Boolean(message.queuePaused) : !busy
    return (
      <MessageRow align="end" className={COLUMN}>
        <MessageContent className="items-end gap-1">
          <PointChips points={message.points} />
          {message.attachments?.length ? (
            <SentAttachments
              conversationId={message.conversationId}
              attachments={message.attachments}
              dim={dim}
            />
          ) : null}
          {(message.content || failed || queued) && (
            <div className="flex w-full min-w-0 items-center justify-end gap-1.5">
              {/* A message that didn't go keeps its place but not the strength a delivered one has:
                  it wears the dimmed green a queued message wears, the same cue for a message that
                  isn't through yet, so the two read alike. The mark that says so is on the line under
                  it, beside the reason, so nothing beside a short message reads wider than the
                  message. */}
              {queued ? (
                <MessageStateRemove
                  onClick={() =>
                    void refusal.write("remove your message", () => removeQueued(message))
                  }
                />
              ) : null}
              {message.content && <UserBubble dim={dim}>{message.content}</UserBubble>}
            </div>
          )}
          {queued && <QueuedLabel message={message} paused={paused} />}
          {failed && <FailedActions message={message} actions={actions} reason={reason} />}
        </MessageContent>
      </MessageRow>
    )
  }

  const error = (
    <MessageState kind="failed" reason={message.statusText ?? "Something went wrong."}>
      {retry ? <MessageStateRetry onClick={retry.onClick} disabled={retry.disabled} /> : null}
    </MessageState>
  )
  const streaming = message.status === "streaming"
  // While this device shows the question as a form, the call's own "waiting" card would repeat it.
  const asking = awaitingClarify
    ? message.tools?.findLast((t) => t.tool === "clarify" && t.status === "running")
    : undefined
  const allTools = message.tools ?? []
  const tools = allTools.filter((t) => t !== asking)
  // The reply's calls in the transcript's own order, which is what a seam counts its `toolsBefore` in:
  // the one call this device hides behind a question form must not shift the ones after it.
  const callIndex = new Map(allTools.map((tool, index) => [tool, index]))
  // The tool group right above already names the running call, so repeating it here is noise.
  const runningTool = tools.some((t) => t.status === "running")
  const unlockCall = tools.find(asksForUnlock)

  // An answered approval and each steer split the reply so they sit where they happened: what
  // Hermes said and ran before, the card or the user's message, then what came after. A steer that
  // landed between two calls splits that run of calls there, by the count the fold kept.
  const breaks: {
    key: string
    offset: number
    time: number
    toolsBefore?: number
    node: ReactNode
  }[] = []
  if (approval?.resolved && approval.contentOffset !== undefined)
    breaks.push({
      key: "approval",
      offset: approval.contentOffset,
      time: approval.requestedAt ?? Infinity,
      node: <ApprovalCard message={message} />,
    })
  for (const steer of message.steers ?? [])
    breaks.push({
      key: steer.id,
      offset: steer.contentOffset,
      time: steer.at,
      toolsBefore: steer.toolsBefore,
      node: (
        <SteerBubble
          conversationId={message.conversationId}
          text={steer.text}
          attachments={steer.files}
        />
      ),
    })
  for (const seam of message.seams ?? []) {
    if (replaced?.has(seam.id)) continue
    breaks.push({
      key: seam.id,
      offset: seam.contentOffset,
      time: seam.at,
      toolsBefore: seam.toolsBefore,
      node: <Compacted compaction={compactionOf(seam, compactions)} />,
    })
  }
  breaks.sort((a, b) => a.offset - b.offset || a.time - b.time)
  // A break past the typing is not drawn yet: it takes its place when the words before it are done,
  // as a call's row does, so nothing stands under text still moving.
  const shownBreaks = breaks.filter((one) => one.offset <= content.length)
  const segments: Segment[] = []
  let start = 0
  let since: { time: number; toolsBefore?: number } = { time: -Infinity }
  for (const b of [
    ...shownBreaks,
    { offset: content.length, time: Infinity, toolsBefore: undefined },
  ]) {
    const end = Math.min(Math.max(b.offset, start), content.length)
    segments.push({
      start,
      end,
      tools: tools.filter((tool) => {
        const at = tool.contentOffset ?? 0
        const index = callIndex.get(tool) ?? 0
        // A call at the offset a break sits on is told apart by the transcript's own count where it
        // has one, and by when it started otherwise.
        const after =
          since.toolsBefore !== undefined ? index >= since.toolsBefore : tool.startedAt > since.time
        const before =
          b.toolsBefore !== undefined ? index < b.toolsBefore : tool.startedAt <= b.time
        return (at > start || (at === start && after)) && (at < end || (at === end && before))
      }),
    })
    start = end
    since = { time: b.time, toolsBefore: b.toolsBefore }
  }

  const thinkingBySegment = new Map<number, RunPart[]>()
  // A run waits for a call this reply draws and has not drawn yet, so it cannot sit under the words
  // still typing and move when the call takes its place. One anchored to a call the reply never draws
  // — a question shown as a form, a call a compaction took — is placed by the rule's own fallback, at
  // the top or after the last call it does draw, as it always was.
  const drawnCalls = new Set(segments.flatMap((segment) => segment.tools.map((t) => t.toolCallId)))
  const heldCalls = new Set(
    tools.filter((tool) => !drawnCalls.has(tool.toolCallId)).map((tool) => tool.toolCallId),
  )
  for (const part of thinking) {
    if (part.afterToolId && heldCalls.has(part.afterToolId)) continue
    const at = segmentOf(part, segments, tools)
    const batch = thinkingBySegment.get(at)
    if (batch) batch.push(part)
    else thinkingBySegment.set(at, [part])
  }
  // Each segment's parts as it draws them, before anything is rendered: a merged row is one row
  // with one key, and a row holds its own state rather than the thread's.
  // Each segment draws the reminders filed under its stretch of the reply; one filed past the
  // typing waits at the end, as the words still being typed do.
  const storedReminders = remindersShown ? message.reminders : undefined
  let callsBefore = 0
  const drawn = segments.map((segment, i) => {
    const lastSegment = i === segments.length - 1
    const reminders = (storedReminders ?? []).filter((reminder) => {
      const at = reminder.contentOffset
      return (at >= segment.start && at < segment.end) || (lastSegment && at === segment.end)
    })
    const runs = showThoughts ? (thinkingBySegment.get(i) ?? NO_RUNS) : NO_RUNS
    const { parts, placed } = toParts(
      content.slice(segment.start, segment.end),
      segment.tools,
      segment.start,
      spans,
      runs,
      reminders,
      callsBefore,
      unlockCall,
    )
    // A stretch no row of the segment took has none to open: the ones that opened the reply, or a
    // reply that only thought, draw as one work row at the top of the segment (ADR 0202).
    const rest = runs.filter((run) => !placed.has(run.key))
    if (rest.length) parts.unshift({ kind: "tools", tools: [], runs: rest })
    callsBefore += segment.tools.length
    return parts
  })
  // A reply's stats come only once it is done and fully revealed, so they never count up.
  const statsShown = showStats && !streaming && !revealing && Boolean(message.stats)
  // The three rows a working reply ends on stand thought, tools, status, in one order that the
  // placing above and this footer below hold between them (ADR 0070). A work row that holds only
  // thinking says the word itself, so the line stays out of it.
  const rowSaysThinking = drawn.some((parts) =>
    parts.some(
      (part) =>
        part.kind === "tools" && part.tools.length === 0 && part.runs.some((run) => run.thinking),
    ),
  )
  // A subagent at work is the chat's news even while a tool card speaks for this reply. A count is
  // data rather than a word: `0 && <line/>` is the numeral 0, which React would draw, so the count
  // is drawn only where it is above zero.
  const subagentCount = subagents ?? 0
  const shown = subagentCount > 0 && Boolean(subagentsInline) && Boolean(onShowSubagents)
  // What the line says, and whether it stands at all, is the one rule's to decide; what the turn is
  // doing is only the rule's to read while the turn still works.
  const own = statusLineOf({
    status: message.status,
    waiting,
    runningCall: runningTool,
    thinks: rowSaysThinking,
    activity: replyActivity(message),
    count: subagentCount,
    countShown: shown,
  })
  const foot = line === undefined ? own : (line ?? undefined)
  // Empty, the row would still add two of the message's gaps around itself, so it is drawn only
  // once the line shows.
  //
  // The line stands last, after everything the reply settled into (ADR 0075): an error or "Stopped"
  // is drawn *instead* of it, and a reply's stats only once it is done — so the only two that can
  // meet are the stats and the count of subagents still at work, and there the live row belongs
  // under the settled one. Nothing of the reply's follows its line, which is what lets a thread one
  // day draw that line in the thread's own place, once, for the count and the catch-up alike.
  const footerLines = [
    // An error on a reply that streamed says so plainly: it isn't the bot's answer.
    failed && (
      <div
        key="failed"
        className={cn(REPLY_INSET, "flex items-start gap-2 text-[15px] text-destructive")}
      >
        {error}
      </div>
    ),
    message.status === "stopped" && (
      <div key="stopped" className={cn(REPLY_INSET, "text-xs text-muted-foreground")}>
        Stopped
      </div>
    ),
    statsShown && <Stats key="stats" message={message} />,
    foot && (
      <LineRow
        key="status"
        line={foot}
        count={subagentCount}
        onOpen={onShowSubagents}
        seed={message.id}
      />
    ),
  ].filter(Boolean)
  const footerShown = footerLines.length > 0
  const footer = footerShown && (
    <div className={cn(COLUMN, "flex flex-col gap-3")}>{footerLines}</div>
  )
  return (
    <div className="flex flex-col gap-3">
      {drawn.map((parts, i) => {
        const last = i === drawn.length - 1
        return (
          <Fragment key={shownBreaks[i - 1]?.key ?? "start"}>
            {i > 0 && shownBreaks[i - 1].node}
            {(parts.length > 0 || (last && footerShown)) && (
              <AssistantRow
                conversationId={message.conversationId}
                reply={message.id}
                streaming={streaming}
                busy={busy}
                parts={parts}
              >
                {last && footer}
              </AssistantRow>
            )}
          </Fragment>
        )
      })}
      {/* A pending approval lives in the composer slot; one answered with no place in the text follows the reply. */}
      {approval?.resolved && approval.contentOffset === undefined && (
        <ApprovalCard message={message} />
      )}
    </div>
  )
}, sameMessage)

/**
 * A live query hands back fresh objects on every write, so a streaming reply would re-render the
 * whole thread with each token. Only a message whose stored value changed renders again — and the
 * fold's draws, which hold each interface's resolved source, compared the same way by value.
 */
function sameMessage(a: MessageItemProps, b: MessageItemProps) {
  for (const key of Object.keys({ ...a, ...b }) as (keyof MessageItemProps)[]) {
    if (key !== "message" && key !== "blocks" && a[key] !== b[key]) return false
  }
  if (a.message !== b.message && JSON.stringify(a.message) !== JSON.stringify(b.message))
    return false
  // What the thread decided the line says is rebuilt by the thread on every render; two decisions
  // that read the same are the same row, and comparing them by reference would redraw a streaming
  // reply on every token.
  if (JSON.stringify(a.line) !== JSON.stringify(b.line)) return false
  return a.blocks === b.blocks || JSON.stringify(a.blocks) === JSON.stringify(b.blocks)
}

/**
 * The reply's parts space themselves rather than the row they sit in: `space-y-3` puts each part's
 * space under it, so the one above a work pair can drop its own and the pair still meets.
 */
const PARTS = "gap-0 space-y-3"

function AssistantRow({
  conversationId,
  reply,
  streaming,
  busy,
  parts,
  header,
  children,
}: {
  conversationId: string
  /** The reply these parts belong to: a block's copy and play symbols are named by it. */
  reply: string
  /** The reply is still being written, so no block of it is a block to take or speak yet. */
  streaming?: boolean
  /** A reply is streaming in this chat, so a card that sends (a missed question) waits. */
  busy?: boolean
  parts: Part[]
  /** Above the reply's own words: where a routine says which run wrote them (ADR 0081). */
  header?: ReactNode
  children?: ReactNode
}) {
  // Every part but a card stands on the reply's edge; a card fills its own gutters (ADR 0047).
  const edge = REPLY_EDGE
  return (
    <MessageRow align="start">
      {/* Above the reply's own flow, not in it: a routine's line belongs to the words under it, so
          the two are one column rather than the row's two cells. */}
      <div className="flex min-w-0 flex-1 flex-col">
        {header}
        <MessageContent className={PARTS}>
          {parts.map((part, index) => {
            const hug = huggingWork(part, parts[index + 1])
            if (part.kind === "clarify")
              return (
                <ClarifyCard
                  key={part.tool.toolCallId}
                  tool={part.tool}
                  conversationId={conversationId}
                  busy={busy}
                />
              )
            if (part.kind === "agent")
              return <AgentCards key={part.tool.toolCallId} tool={part.tool} />
            if (part.kind === "vault") return <VaultUnlockCard key={part.tool.toolCallId} />
            // Keyed by whatever opened it — the call it starts with, or the thinking that led into
            // it — so a row a reader opened is not remounted, and its sheet not shut, the moment
            // the other of the two lands (ADR 0202).
            if (part.kind === "tools")
              return (
                <div key={rowKey(part)} className={cn(edge, hug)}>
                  <div className="w-full max-w-xl">
                    <ToolGroup tools={part.tools} runs={part.runs} />
                  </div>
                </div>
              )
            if (part.kind === "reminder")
              return (
                <div key={`reminder-${index}`} className={cn(edge, hug)}>
                  <div className="w-full max-w-xl">
                    <ReminderRow reminder={part.reminder} />
                  </div>
                </div>
              )
            if (part.kind === "media")
              return (
                <MediaTag
                  key={part.at}
                  conversationId={conversationId}
                  paths={part.paths}
                  className={edge}
                />
              )
            if (part.kind === "openui")
              return (
                <div key={part.at} className={edge}>
                  <Suspense fallback={null}>
                    <OpenUIBlock
                      source={part.block.source}
                      open={part.block.open}
                      streaming={part.block.streaming}
                      draw={part.block.draw}
                    />
                  </Suspense>
                </div>
              )
            return (
              <div key={part.at} className={cn(edge, "flex flex-col gap-1")}>
                <Markdown className={REPLY_TEXT}>{part.text}</Markdown>
                {streaming ? null : (
                  <BlockActions id={`${reply}-${part.at}`} text={part.text} />
                )}
              </div>
            )
          })}
          {children}
        </MessageContent>
      </div>
    </MessageRow>
  )
}
