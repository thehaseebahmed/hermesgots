/**
 * A routine's run, at `/routines/run/<run>`: the transcript the run wrote, read-only, under a bar
 * naming the routine that ran and when — reached from a run's bar or an agenda row on the routines
 * screen, and from the notification a delivery pushed (ADR 0210).
 *
 * The address names the run alone, because a notification cannot name the bot: the plugin knows the
 * bot's character, not this device's profile id. So the screen asks every enabled bot for its
 * routines and takes the answer that holds the run (`ownerOfRun`) — the same read the routines screen
 * makes, through the same door.
 *
 * Nothing can be answered here: a `cron` session refuses a turn, and the run is the host's. So there
 * is no composer, no steer and no approval, and the composer's place says why. A run the host has
 * swept, or one no bot of this device's ever made, says so rather than drawing an empty thread.
 */
import { useCallback, useEffect, useMemo, useRef } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { useParams } from "react-router"

import { BackButton } from "@/components/back-button"
import { Bot } from "@/components/bot"
import { ChatHeader } from "@/components/chat/chat-header"
import { MessageItem } from "@/components/chat/message-item"
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import { connectionKey, serverConfig } from "@/lib/connection"
import { RUN_STATUS } from "@/lib/cron"
import { db, type Message, type Profile } from "@/lib/db"
import { formatDuration } from "@/lib/format"
import { COMPOSER_SLOT, THREAD_GUTTER } from "@/lib/layout"
import { setBackGuard } from "@/lib/native"
import { useNav } from "@/lib/nav"
import { useDraws } from "@/lib/openui-draws"
import { useDismissPushes } from "@/lib/push"
import { askAll, useRoutineReads } from "@/lib/routine-reads"
import { ownerOfRun, runAddress } from "@/lib/routine-run"
import { RUN_GONE, RUN_UNREAD, ranOn, useRoutineTranscript } from "@/lib/routine-transcript"
import { useBotOptions } from "@/lib/use-bot-options"
import { cn } from "@/lib/utils"

/** No rows at all, as the same value on every render. */
const NO_ROWS: Message[] = []

/** A run an older plugin published a record for: the bot it ran for, its name and when it ran. */
interface RecordedRun {
  bot: Profile
  title: string
  ranAt: number
}

/** Nothing drawn while the bots are still being read. */
function PendingRun() {
  return (
    <>
      <ChatHeader title="" />
      <div className="flex flex-1 items-start gap-2 px-4 py-3 text-sm text-muted-foreground">
        <Spinner className="size-4" /> Loading the run…
      </div>
    </>
  )
}

export function RoutineRunPage() {
  const { runId = "" } = useParams()
  const { up } = useNav()
  const back = useCallback(() => up("/routines"), [up])
  useEffect(
    () =>
      setBackGuard(() => {
        back()
        return true
      }),
    [back],
  )
  const bots = useBotOptions()
  const { of } = useRoutineReads()
  // Every bot asked once for this run: the answer that holds it says which bot it ran for, and a bot
  // that is slow, refused or plugin-less simply holds none. The ids are the key, so a bot renamed or
  // linked elsewhere is a read of its own.
  const asked = useRef<string | undefined>(undefined)
  const keys = bots?.map((bot) => `${bot.id}\n${connectionKey(bot)}`).join("|")
  useEffect(() => {
    if (!bots || asked.current === keys) return
    asked.current = keys
    // The door draws the screen when an answer lands; nothing here keeps an answer of its own.
    void askAll(bots)
  }, [bots, keys])

  const answers = useMemo(
    () => (bots ?? []).map((bot) => ({ bot, read: of(bot.id, connectionKey(bot)) })),
    [bots, of],
  )
  const owner = ownerOfRun(answers, runId)
  const settled = Boolean(bots && answers.length && answers.every((one) => one.read !== undefined))
  // The run's push leaves the tray now that its screen is open: wait for owner resolution so an
  // execution-id visit dismisses once under the session id rather than firing twice.
  useDismissPushes(settled ? (owner ? runAddress(owner.run) : runId) : undefined)
  // A run outside the ledger's window may still be one an older plugin published a record for. That
  // record names the bot it ran for, which is the one thing the ledger was saying, so the run is read
  // from it — `null` for a run no record names, `undefined` while the read is out.
  const recorded = useLiveQuery(async (): Promise<RecordedRun | null> => {
    const record = await db.conversations
      .filter((row) => row.routine === true && row.hermesSessionId === runId)
      .first()
    const bot = record ? await db.profiles.get(record.profileId) : undefined
    return record && bot ? { bot, title: record.title, ranAt: record.updatedAt } : null
  }, [runId])
  const bot = owner?.bot ?? recorded?.bot
  const server = useMemo(() => (bot ? serverConfig(bot) : undefined), [bot])
  const runSession = owner ? runAddress(owner.run) : recorded ? runId : null
  const transcript = useRoutineTranscript(server, runSession)
  const messages = transcript.messages ?? NO_ROWS
  const draws = useDraws(messages, server)

  // A bot that has not answered yet is still being read, so nothing is claimed about the run either.
  if (!bots || !answers.length || answers.some((one) => one.read === undefined))
    return <PendingRun />
  if (recorded === undefined) return <PendingRun />

  // No bot's answer holds the run. A host that refused to answer could be holding it, so its refusal
  // is the host being away rather than the run being swept — and the two say different things.
  const refused = answers.some((one) => one.read?.error || one.read?.pluginMissing)
  // A run Hermes has claimed but not written yet answers 404 for its session: the bar says Running,
  // and an empty read there is nothing to say rather than a run the host has swept.
  const inFlight = owner?.run.status === "running"
  const gone = !inFlight && transcript.loaded && messages.length === 0
  const outcome =
    owner && owner.run.status !== "ok" ? RUN_STATUS[owner.run.status].words : undefined
  const took =
    owner?.run.finishedAt && owner.run.finishedAt > owner.run.startedAt
      ? formatDuration(owner.run.finishedAt - owner.run.startedAt)
      : undefined
  const ranAt = owner?.run.startedAt ?? recorded?.ranAt
  const line = ranAt
    ? [
        outcome && `${outcome}${took ? ` · took ${took}` : ""}`,
        owner?.run.error,
        `Ran ${ranOn(ranAt)}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ChatHeader
        pinned
        leading={<BackButton label="Back to routines" onClick={back} floating />}
        title={owner?.job.title ?? recorded?.title ?? "Run"}
        line={line ? { words: line } : undefined}
        head={bot ? <Bot id={bot.botId} animate className="size-10" /> : undefined}
      />

      {!bot ? (
        <p data-slot="run-note" className="px-4 py-3 text-sm text-muted-foreground">
          {refused ? RUN_UNREAD : RUN_GONE}
        </p>
      ) : (
        <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <MessageScroller className="flex-1">
            <MessageScrollerViewport aria-label="Run transcript">
              <MessageScrollerContent className={cn("w-full gap-6 pt-6 pb-6", THREAD_GUTTER)}>
                {messages.map((message) => (
                  <MessageScrollerItem key={message.id} messageId={message.id}>
                    <MessageItem
                      message={message}
                      // A run is read, not measured: no stats row and nothing counting its tokens.
                      showStats={false}
                      blocks={draws.get(message.id)}
                    />
                  </MessageScrollerItem>
                ))}
                {(gone || transcript.failed) && (
                  <p data-slot="routine-run-note" className="px-2 text-sm text-muted-foreground">
                    {gone ? RUN_GONE : RUN_UNREAD}
                  </p>
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
          </MessageScroller>
        </MessageScrollerProvider>
      )}

      <div data-slot="composer-slot" data-toast-above className={COMPOSER_SLOT}>
        <p
          data-slot="routine-note"
          className="mx-auto max-w-xl rounded-2xl bg-muted px-4 py-3 text-center text-sm text-muted-foreground"
        >
          {`Read-only: Hermes won't take a reply in a routine's run. Say it in a chat with ${
            bot?.name || "the bot"
          }.`}
        </p>
      </div>
    </div>
  )
}
