/**
 * A sub-agent's own chat, read only: what it was asked, what it did and what it said, drawn with
 * the same rows as a chat's transcript. A sub-agent is a session of its own on the host, so its
 * messages are read the way a chat's are (`/api/sessions/{id}/messages`), and read again while it
 * works. The same body fills the work panel's pane in a coding session and the sheet a plain chat
 * opens.
 */
import { useEffect, useMemo, useState } from "react"
import { XIcon } from "lucide-react"

import { readPage, type Connection } from "@/chat-next/api"
import { PAGE } from "@/chat-next/pages"
import { foldTurns, type Row } from "@/chat-next/fold"
import { chatRows } from "@/chat-next/rows"
import { receiptOf } from "@/lib/clarify-receipt"
import type { Bot } from "@/components/bots"
import {
  AnswerLine,
  BotText,
  CompactionLine,
  DayLine,
  MyBubble,
  ThreadCard,
  WorkRow,
} from "@/components/chat-parts"
import { AskedCard } from "@/components/asked-card"
import { PageSheet } from "@/components/page-frame"
import { PanelFrame, RoundButton } from "@/components/previewer"
import { subagentWords, type SubagentState } from "@/lib/session-work"

/** The most pages read: a sub-agent's work is short, and a sheet isn't the place for a long one. */
const MAX_PAGES = 6
/** How often a sub-agent still at work is read again. */
const AGAIN_MS = 4_000

/** The chat's transcript while the sub-agent's messages are read. */
function SubAgentSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-skeleton="sub-agent" className="m-skeleton flex flex-col gap-4 py-1">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="flex justify-end">
        <div className="flex w-3/5 flex-col gap-1.5 rounded-2xl bg-muted px-4 py-3">
          <span className="m-skeleton-block h-4 w-full rounded-full" />
          <span className="m-skeleton-block h-4 w-2/3 rounded-full" />
        </div>
      </div>
      <div aria-hidden className="flex items-center gap-2">
        <span className="m-skeleton-block size-6 shrink-0 rounded-full" />
        <span className="m-skeleton-block h-3.5 w-16 rounded-full" />
      </div>
      <div aria-hidden className="flex flex-col gap-1.5">
        <span className="m-skeleton-block h-4 w-full rounded-full" />
        <span className="m-skeleton-block h-4 w-3/4 rounded-full" />
      </div>
    </div>
  )
}

/** The sub-agent's transcript, drawn as a chat's rows are. */
export function SubAgentChat({
  bot,
  connection,
  session,
  working,
  start,
}: {
  bot: Bot
  connection: Connection
  /** The sub-agent's own session on the host. */
  session: string
  working: boolean
  /** Storybook's loading frame: the transcript stays pending. */
  start?: "reading"
}) {
  const [read, setRead] = useState<{ rows: Row[]; more: boolean } | "failed">()
  const { server, key } = connection
  useEffect(() => {
    if (start === "reading") return
    const controller = new AbortController()
    const host = { server, key }
    let timer: ReturnType<typeof setTimeout> | undefined
    const once = async () => {
      try {
        const pages: Row[][] = []
        for (let at = 0; at < MAX_PAGES; at++) {
          const page = await readPage(host, session, at * PAGE, controller.signal)
          pages.unshift(page)
          if (page.length < PAGE) break
        }
        if (controller.signal.aborted) return
        const more = (pages[0]?.length ?? 0) >= PAGE && pages.length === MAX_PAGES
        setRead({ rows: pages.flat(), more })
      } catch {
        if (!controller.signal.aborted) setRead((was) => (was && was !== "failed" ? was : "failed"))
      }
      if (working && !controller.signal.aborted) timer = setTimeout(() => void once(), AGAIN_MS)
    }
    void once()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [server, key, session, working, start])

  const rows = useMemo(
    () =>
      read && read !== "failed"
        ? chatRows({ turns: foldTurns(read.rows, { partial: read.more }), running: working })
        : [],
    [read, working],
  )

  if (read === undefined) return <SubAgentSkeleton label="Reading what it did…" />
  if (read === "failed")
    return (
      <p className="text-sm text-muted-foreground">Couldn’t reach {bot.host} to read it.</p>
    )
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing written yet.</p>

  return (
    <div role="log" className="m-loaded flex flex-col gap-4 pb-2">
      {read.more && (
        <p className="text-xs text-muted-foreground">Its earliest steps aren’t shown.</p>
      )}
      {rows.map((row) => {
        switch (row.k) {
          case "day":
            return <DayLine key={row.id} label={row.t} />
          case "compaction":
            return <CompactionLine key={row.id} />
          case "me":
            return (
              <MyBubble
                key={row.id}
                text={row.t}
                at={row.at}
                botName={bot.name}
                files={row.files?.map((file) => file.name)}
              />
            )
          case "bot":
            return (
              <BotText
                key={row.id}
                text={row.t}
                caret={row.caret}
                stopped={row.stopped}
                at={row.at}
              />
            )
          case "work":
            return (
              <WorkRow
                key={row.id}
                title={row.title}
                sub={row.sub}
                added={row.added}
                removed={row.removed}
                steps={row.steps}
                done={row.done}
                stopped={row.stopped}
              />
            )
          case "helper":
            return <ThreadCard key={row.id} title={row.t} sub={row.sub} />
          case "asked": {
            const model = receiptOf(row.call)
            return model ? <AskedCard key={row.id} bot={bot} model={model} /> : null
          }
          case "answer":
            return <AnswerLine key={row.id} text={row.t} deny={row.deny} />
          default:
            return null
        }
      })}
    </div>
  )
}

/** A plain chat's sub-agent sheet: the transcript in a sheet over the chat. */
export function SubAgentSheet({
  bot,
  connection,
  session,
  title,
  sub,
  working,
  start,
  onClose,
}: {
  bot: Bot
  connection: Connection
  /** The sub-agent's own session on the host. */
  session: string
  title: string
  /** Where it stands: at work, finished or stopped. */
  sub: string
  working: boolean
  /** Storybook's loading frame: the transcript stays pending. */
  start?: "reading"
  onClose: () => void
}) {
  return (
    <PageSheet title={title} sub={sub} onClose={onClose}>
      <SubAgentChat
        bot={bot}
        connection={connection}
        session={session}
        working={working}
        start={start}
      />
    </PageSheet>
  )
}

/**
 * A sub-agent's chat in the work panel's pane, read only: the panel swaps its list for this and a
 * close cross at the header's right brings the list back, as a changed file's viewer does. The
 * header has no icon tile since the subtitle already names the model and status.
 */
export function SubAgentPane({
  bot,
  connection,
  session,
  title,
  state,
  model,
  start,
  onBack,
}: {
  bot: Bot
  connection: Connection
  /** The sub-agent's own session on the host. */
  session: string
  title: string
  state: SubagentState
  /** The child's model route, shown as provider/model in the subtitle. */
  model?: string
  /** Storybook's loading frame: the transcript stays pending. */
  start?: "reading"
  onBack: () => void
}) {
  const working = state === "running" || state === "starting"
  const sub = subagentWords(state, model)
  return (
    <PanelFrame label={`Sub-agent: ${title}`} embedded onClose={onBack}>
      <header className="flex shrink-0 items-center gap-3 px-4 pt-3 pb-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold" title={title}>
            {title}
          </p>
          <p className="truncate text-xs text-muted-foreground" title={sub}>
            {sub}
          </p>
        </div>
        <RoundButton label="Close" onClick={onBack} icon={XIcon} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <SubAgentChat
          bot={bot}
          connection={connection}
          session={session}
          working={working}
          start={start}
        />
      </div>
    </PanelFrame>
  )
}
