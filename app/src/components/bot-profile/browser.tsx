/**
 * The browser sessions, in the Browser tab of a bot's profile: one row each time Hermes asked this
 * bot's plugin for a browser, newest first, and every row opens the browser page for this bot.
 *
 * The browser itself is a page of its own (ADR 0226): a frame, the controls that drive it and the
 * holder that says who is driving need the whole screen, and a profile tab is a page of the profile.
 * What the tab holds is the way in — the sessions the browser was opened for — and the bot rides the
 * address (`/browser?bot=`), so the page a reader opens can never drive another bot's browser.
 */
import { useState } from "react"
import { Globe, MonitorIcon, XIcon } from "lucide-react"
import { Link } from "react-router"

import { BrowserModeIcon } from "@/components/bot-browser-page"
import { EmptyPane } from "@/components/empty-pane"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { serverConfig } from "@/lib/connection"
import type { Profile } from "@/lib/db"
import { usePluginBrowserReason, usePluginFeature, usePluginSettled } from "@/lib/features"
import { formatWhen } from "@/lib/format"
import { BROWSER_SESSIONS_MS, READ_TIMEOUT_MS } from "@/lib/freshness"
import { closeBrowserSession, getBrowserSessions, type BrowserSession } from "@/lib/hermes"
import { usePoll } from "@/lib/poll"
import { tell } from "@/lib/tell"
import { useNow } from "@/lib/threads"

/**
 * What the pane says when the host answered without the feature, and when it never answered at all.
 * The second is not a refusal: a host that is away has said nothing about whether it can, and a
 * host that can't says why in its own words, on a line under the sentence.
 */
const NO_BROWSER = "This bot's host can't show a browser."
const NO_ANSWER = "This bot's host didn't answer whether it can show a browser."
const NO_LIST = "This bot's host doesn't list its browser sessions."

export function BrowserTab({ profile }: { profile: Profile }) {
  const config = serverConfig(profile)
  const answer = usePluginFeature(config, "browser")
  /** The host's own words for why it can't, where it gave any (ADR 0225). */
  const why = usePluginBrowserReason(config)
  const supported = answer === "yes"
  /** Whether the host's read has ended at all: until it has, nobody has said it can't browse. */
  const settled = usePluginSettled(config)
  /** Whether this host lists the sessions it has opened a browser for (plugin 0.8x and newer). */
  const lists = usePluginFeature(config, "browser_sessions")
  /** Whether this host can close the tab a session opened (ADR 0228). */
  const closes = usePluginFeature(config, "browser_close") === "yes"
  /** Whether this host can draw the user's Chrome on the phone (ADR 0244). */
  const views = usePluginFeature(config, "webbridge_view") === "yes"
  const [sessions, setSessions] = useState<BrowserSession[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  /** The row being closed, so its own control says it is at work rather than the whole list. */
  const [closing, setClosing] = useState<string | null>(null)
  const now = useNow()
  const open = `/browser?bot=${encodeURIComponent(profile.id)}`

  /**
   * Closes one tab: the host closes the page it opened and forgets the row, and the row goes from
   * this list at once rather than at the next read. A page the browser had already let go still
   * takes its row with it — the reader asked for that row to be gone either way (ADR 0228).
   */
  const close = async (session: BrowserSession) => {
    setClosing(session.id)
    try {
      const { closed } = await closeBrowserSession(
        config,
        session.id,
        AbortSignal.timeout(READ_TIMEOUT_MS),
      )
      setSessions((rows) => (rows ?? []).filter((row) => row.id !== session.id))
      tell.info(closed ? "Tab closed" : "That tab had already gone")
    } catch (failed) {
      // A refusal is the tab's state, not something to say in passing: it stays on screen under
      // the rows, where a reader can read the host's own words and press again.
      setFailure(
        failed instanceof Error && failed.message ? failed.message : "The tab didn't close.",
      )
    } finally {
      setClosing(null)
    }
  }

  // The list, read again while the tab is open and when the reader comes back: a session appears
  // the moment a turn asks for a browser, which is usually while this tab sits behind a chat.
  usePoll(
    (signal) => {
      void getBrowserSessions(
        config,
        AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
      )
        .then((rows) => {
          setSessions(rows)
          setFailure(null)
        })
        .catch((failed: unknown) => {
          if (signal.aborted) return
          setFailure(
            failed instanceof Error && failed.message ? failed.message : "The list didn't answer.",
          )
        })
    },
    BROWSER_SESSIONS_MS,
    [profile.id, lists],
    { active: lists === "yes" },
  )
  if (answer === "unknown" && !settled)
    return (
      <div className="flex min-h-40 items-center justify-center">
        <Spinner />
      </div>
    )

  if (!supported)
    return (
      <div data-profile-browser className="flex min-h-56 flex-col">
        <EmptyPane icon={Globe} slot="browser-empty">
          {answer === "no" ? NO_BROWSER : NO_ANSWER}
          {answer === "no" && why ? (
            <span className="mt-1 block text-xs text-muted-foreground/80" data-browser-why>
              {why}
            </span>
          ) : null}
        </EmptyPane>
      </div>
    )

  return (
    <div data-profile-browser className="flex flex-col gap-2">
      {lists === "yes" && sessions === null && !failure ? (
        <div className="flex min-h-40 items-center justify-center">
          <Spinner />
        </div>
      ) : sessions?.length ? (
        <div data-browser-sessions className="flex flex-col gap-2">
          {sessions.map((session) => {
            const when = session.at ? Date.parse(session.at) : Number.NaN
            const page = session.title || session.url || "Untitled page"
            const line = (
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{page}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {Number.isNaN(when) ? session.url : formatWhen(when, now)}
                  {session.url ? ` · ${session.url}` : ""}
                </span>
              </span>
            )
            if (session.browser === "webbridge") {
              const body = (
                <>
                  <BrowserModeIcon mode="webbridge" className="size-4 text-muted-foreground" />
                  {line}
                </>
              )
              const look = "flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-left"
              return views ? (
                <Link
                  key={session.id}
                  to={`${open}&chrome=${encodeURIComponent(session.id)}`}
                  data-browser-session={session.id}
                  data-browser-session-kind="webbridge"
                  className={`${look} transition-colors hover:bg-muted/60`}
                >
                  {body}
                </Link>
              ) : (
                <div
                  key={session.id}
                  data-browser-session={session.id}
                  data-browser-session-kind="webbridge"
                  className={look}
                >
                  {body}
                </div>
              )
            }
            return (
              <div
                key={session.id}
                data-browser-row={session.id}
                className="flex items-center gap-1 rounded-2xl border bg-card pr-2 transition-colors hover:bg-muted/60"
              >
                <Link
                  to={open}
                  data-browser-session={session.id}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-1 pl-4 text-left"
                >
                  <BrowserModeIcon mode="builtin" className="size-4 text-muted-foreground" />
                  {line}
                </Link>
                {closes ? (
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    // A thumb's width, as every control on this list is (AGENTS.md's 44px floor).
                    className="size-11 shrink-0 rounded-full text-muted-foreground"
                    aria-label={`Close ${page}`}
                    data-browser-close={session.id}
                    disabled={closing === session.id}
                    onClick={() => void close(session)}
                  >
                    <XIcon />
                  </Button>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : (
        // Nothing to list yet: the tab says why, and the door stands under it — the one thing a
        // reader with no sessions can still do.
        <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-2xl border bg-card px-6 py-8 text-center">
          <MonitorIcon aria-hidden className="size-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground" data-profile-empty="browser">
            {failure ?? (lists === "no" ? NO_LIST : "The bot hasn't browsed yet.")}
          </p>
          <Button nativeButton={false} render={<Link to={open} />} data-profile-browser-open>
            Open the browser
          </Button>
        </div>
      )}
      {failure && sessions?.length ? (
        <p className="text-xs text-muted-foreground">{failure}</p>
      ) : null}
    </div>
  )
}
