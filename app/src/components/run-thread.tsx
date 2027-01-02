/**
 * A routine's run, drawn read-only by the normal thread view: the thread's log, a skeleton while
 * its session's transcript is read, and the note that says nothing can be sent from it. A run whose
 * answer is in the inbox opens on that answer instead, over a box that starts a thread from it.
 */
import { useMemo } from "react"

import type { ChatSnapshot } from "@/chat-next/driver"
import { readOnlySnapshot } from "@/chat-next/read-only"
import { ChatLog } from "@/components/chat-log"
import { MyBubble } from "@/components/chat-parts"
import type { Bot } from "@/components/bots"
import type { ActivityWork } from "@/components/activity-rail"
import { FootSlot, PillButton } from "@/components/page-frame"
import type { HostConnection } from "@/lib/plugin-info"
import { ROUTINE_KIND, wrapRoutineNote } from "@/lib/routine-message"

const noop = () => undefined

/** The run's transcript as the thread log draws it. Every control is inert, since a run is read only. */
export function RunThreadLog({
  bot,
  snap,
  host,
  onOpenActivity,
  onOpenRoutine,
}: {
  bot: Bot
  snap: ChatSnapshot
  host?: HostConnection
  onOpenActivity?: (work: ActivityWork) => void
  onOpenRoutine?: () => void
}) {
  return (
    // Full width, so a log of a few words keeps the column's edge rather than centring itself.
    <div className="w-full">
      <ChatLog
        bot={bot}
        snap={snap}
        onOlder={noop}
        onEarlier={noop}
        onRetry={noop}
        onResend={noop}
        onRemove={noop}
        onSteerQueued={noop}
        onRemoveQueued={noop}
        host={host}
        calm
        onOpenActivity={onOpenActivity}
        onOpenRoutine={onOpenRoutine}
      />
    </div>
  )
}

/** A run's page in the thread view: its log, the prompt while it reads, or the read's own words. */
export function RunThreadBody({
  bot,
  snap,
  host,
  prompt,
  loading,
  reading,
  failed,
  error,
  onOpenActivity,
}: {
  bot: Bot
  snap?: ChatSnapshot
  host?: HostConnection
  /** The routine's prompt, kept while its session is read or holds no rows. */
  prompt: string
  loading: boolean
  /** The words for a transcript that could not be read. */
  reading?: string
  failed: boolean
  /** The host's last error for a failed run. */
  error?: string
  onOpenActivity?: (work: ActivityWork) => void
}) {
  if (loading)
    return (
      <div className="mx-auto flex w-full max-w-[672px] flex-col gap-4">
        {prompt && <MyBubble text={prompt} botName={bot.name} />}
        <div role="status" data-skeleton="run" className="m-skeleton flex flex-col gap-3">
          <span className="sr-only">Reading this run…</span>
          {[0, 1].map((tool) => (
            <div key={tool} aria-hidden className="flex items-center gap-2">
              <span className="m-skeleton-block size-4 shrink-0 rounded-sm" />
              <span className="m-skeleton-block h-3.5 w-40 rounded-full" />
            </div>
          ))}
          <div aria-hidden className="flex flex-col gap-2 pt-1">
            <span className="m-skeleton-block h-4 w-full rounded-full" />
            <span className="m-skeleton-block h-4 w-11/12 rounded-full" />
            <span className="m-skeleton-block h-4 w-3/4 rounded-full" />
          </div>
        </div>
      </div>
    )
  if (reading)
    return (
      <div className="mx-auto flex w-full max-w-[672px] flex-col gap-4">
        {prompt && <MyBubble text={prompt} botName={bot.name} />}
        <p className="text-sm text-muted-foreground">{reading}</p>
      </div>
    )
  return (
    <div className="m-loaded mx-auto flex w-full max-w-[672px] flex-col gap-4">
      {snap && snap.turns.length > 0 ? (
        <RunThreadLog bot={bot} snap={snap} host={host} onOpenActivity={onOpenActivity} />
      ) : (
        prompt && <MyBubble text={prompt} botName={bot.name} />
      )}
      {failed && (
        <p className="rounded-2xl bg-destructive/8 px-3 py-2.5 font-mono text-[13px] break-words text-destructive-ink">
          {error ?? "The run stopped with an error."}
        </p>
      )}
    </div>
  )
}

/** In the composer's place: why a run can't be continued, and where to follow up instead. */
export function RunReadOnlyNote({ botName }: { botName: string }) {
  return (
    <div className="px-4">
      <p className="mx-auto max-w-xl rounded-2xl bg-muted px-4 py-3 text-center text-sm text-muted-foreground">
        A run can’t be continued. To follow up, ask {botName} in a chat.
      </p>
    </div>
  )
}

/**
 * A routine's answer, opened from the inbox: what it said, under the routine's line that opens the whole run, and
 * the reader's first words under it while the thread they start is being made.
 */
export function AnswerBody({
  bot,
  name,
  jobId,
  text,
  at,
  host,
  sending,
  onShowRun,
}: {
  bot: Bot
  name: string
  jobId: string
  text: string
  /** When it was delivered, in ms. */
  at: number
  host?: HostConnection
  /** The words on their way into a new thread. */
  sending?: string
  onShowRun: () => void
}) {
  const snap = useMemo(
    () =>
      readOnlySnapshot([
        {
          id: 1,
          role: "assistant",
          display_kind: ROUTINE_KIND,
          content: wrapRoutineNote({ name, jobId, text }),
          timestamp: Math.floor(at / 1000),
        },
      ]),
    [name, jobId, text, at],
  )
  return (
    <div className="m-loaded mx-auto flex w-full max-w-[672px] flex-col gap-4">
      <RunThreadLog bot={bot} snap={snap} host={host} onOpenRoutine={onShowRun} />
      {sending && <MyBubble text={sending} botName={bot.name} />}
    </div>
  )
}

/** In the composer's place once a thread was started from the answer: the way back into it. */
export function AnswerThreadLink({ onOpen }: { onOpen: () => void }) {
  return (
    <FootSlot className="flex justify-center">
      <PillButton size={48} dark onClick={onOpen}>
        Open the conversation
      </PillButton>
    </FootSlot>
  )
}
