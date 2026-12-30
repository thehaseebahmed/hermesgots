import { useState } from "react"
import { CheckIcon, CopyIcon, SettingsIcon } from "lucide-react"
import { Link } from "react-router"

import { Bot } from "@/components/bot"
import { DEFAULT_BOT_ID } from "@/components/bots"
import { RepoChoice } from "@/components/repo-choice"
import { Button } from "@/components/ui/button"
import { useReadyLine } from "@/lib/greeting"
import { repoKey, type RepoRef } from "@/lib/workspace"

/** What a chat or session not started yet says: the greeting, then one of the bot's lines. */
export function ReadyLine({ botId, id }: { botId?: string; id?: string }) {
  const { greeting, line } = useReadyLine(botId ?? DEFAULT_BOT_ID, id)
  return (
    <div className="flex max-w-xs flex-col gap-0.5 text-lg font-medium tracking-tight">
      {greeting && <p>{greeting}</p>}
      <p>{line}</p>
    </div>
  )
}

export const SETUP_COPY = "Point Gots at your Hermes Agent API server to start chatting."

export const THREAD_MISSING = "The thread didn't load."

const PANE = "flex flex-1 flex-col items-center justify-center px-4 pt-24 pb-8 text-center"

export function EmptyChatState({
  botId,
  configured,
  session,
  hint,
  id,
  line = true,
}: {
  botId?: string
  configured: boolean
  /**
   * A project session not started yet: the repos it will work in. `selected` and `onToggle` make the
   * list live — the start screen's choice — while a draft session leaves them out and every repo is
   * drawn chosen.
   */
  session?: {
    repos: RepoRef[]
    /** The repositories still chosen, by `repoKey`; absent means every one. */
    selected?: readonly string[]
    /** Switches one repository on or off, where the choice is live. */
    onToggle?: (key: string) => void
  }
  /** A muted line where the repositories would stand, for a screen with none to draw. */
  hint?: string
  /** The chat or session on screen, none for a new chat. */
  id?: string
  line?: boolean
}) {
  const repos = session?.repos ?? []
  return (
    <div className={`${PANE} gap-6`}>
      <Bot id={botId} animate mood="wave" className="size-24" />
      {configured ? (
        <div className="flex max-w-md flex-col items-center gap-3">
          {line && <ReadyLine botId={botId} id={id} />}
          {repos.length ? (
            <RepoChoice
              repos={repos}
              selected={session?.selected ?? repos.map(repoKey)}
              onToggle={session?.onToggle}
            />
          ) : hint ? (
            <p className="max-w-xs text-sm text-muted-foreground">{hint}</p>
          ) : null}
        </div>
      ) : (
        <>
          <p className="max-w-sm text-sm text-muted-foreground">{SETUP_COPY}</p>
          <Button nativeButton={false} render={<Link to="/settings" />} size="lg">
            <SettingsIcon data-icon="inline-start" />
            Open settings
          </Button>
        </>
      )}
    </div>
  )
}

/**
 * A thread this device could not read: it says so, offers the read again, and can hand support the
 * facts of the read that failed — written to the clipboard, or shown to be copied by hand where the
 * clipboard is refused.
 */
export function MissingThread({
  onRetry,
  details,
}: {
  onRetry: () => void
  details: () => string
}) {
  const [copied, setCopied] = useState<boolean | "failed">(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details())
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied("failed")
    }
  }
  return (
    <div className={`${PANE} gap-3`}>
      <p className="text-sm font-medium">{THREAD_MISSING}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" className="min-h-11" onClick={onRetry}>
          Try again
        </Button>
        <Button variant="ghost" className="min-h-11" onClick={() => void copy()}>
          {copied === true ? <CheckIcon /> : <CopyIcon />}
          Copy details
        </Button>
      </div>
      {copied === "failed" && (
        <pre className="max-h-64 w-full max-w-md overflow-auto rounded-2xl bg-muted p-3 text-left font-mono text-xs leading-relaxed break-all whitespace-pre-wrap select-all">
          {details()}
        </pre>
      )}
    </div>
  )
}
