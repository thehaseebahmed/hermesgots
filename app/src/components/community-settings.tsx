/**
 * Settings › Community: the live leaderboard, then the reader's own place on it: the switch that joins
 * and leaves, what joining shares, and the name the board shows. Community is offered only while an
 * account is signed in, and signing in joins nothing (ADR 0295).
 */
import { ExternalLinkIcon, PenLineIcon, TrophyIcon } from "lucide-react"
import { lazy, Suspense, useContext, useState } from "react"

import { Banner } from "@/components/banner"
import type { Bot } from "@/components/bots"
import { HubBotContext } from "@/components/hub-bot-context"
import { Presence } from "@/components/presence"
import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { BottomSheet } from "@/components/sheets"
import { Input } from "@/components/ui/input"
import { useAccountSession } from "@/lib/account-session"
import {
  joinCommunity,
  leaveCommunity,
  renameCommunity,
  rowOf,
  useBoards,
  useCommunity,
  type Boards,
  type Me,
} from "@/lib/community"
import { defaultFace } from "@/lib/face"

// The towers and their engine load with the page that draws them.
const LeaderboardBoard = lazy(() =>
  import("@/components/leaderboard-board").then((m) => ({ default: m.LeaderboardBoard })),
)

/** Who stands on the towers where no bot's hub is open, as in Lineup. */
const GUIDE: Bot = {
  id: "leaderboard",
  name: "Gots",
  host: "",
  presence: "idle",
  face: defaultFace("leaderboard"),
}

/** How the page changes the reader's place: the site's own routes, or a story's stand-ins. */
export interface CommunityActions {
  join: () => Promise<Me>
  leave: () => Promise<Me>
  rename: (login: string) => Promise<Me>
}

const LIVE: CommunityActions = {
  join: joinCommunity,
  leave: leaveCommunity,
  rename: renameCommunity,
}

const SHARED = [
  "Your name on the board — your GitHub username, or a handle Gots makes up",
  "Tokens used per day, model and mode (plan, auto, accept edits, chat)",
  "Counts from the last 35 days, sent when you join and kept up to date by your bots' hosts",
]

const NEVER =
  "Never shared: messages, prompts, files, repos, projects, session titles or your email."

const format = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

function wordsOf(error: unknown, fallback: string): string {
  const words = error instanceof Error ? error.message.trim() : ""
  return words || fallback
}

function SharingNotes() {
  return (
    <div className="flex flex-col gap-3 px-1 text-sm text-muted-foreground">
      <ul className="flex list-disc flex-col gap-1.5 pl-5">
        {SHARED.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {/* The promise, set off from the list and in the page's own ink: it is the line a reader is
          deciding on, not one more bullet. */}
      <p className="border-t border-border pt-3 text-foreground">{NEVER}</p>
    </div>
  )
}

export function CommunitySettings() {
  const account = useAccountSession()
  const signedIn = account.status === "signed-in"
  const { me, setMe } = useCommunity(signedIn)
  const { boards, reload } = useBoards(signedIn)
  if (!signedIn) return null
  return (
    <CommunityPage
      me={me}
      boards={boards}
      actions={LIVE}
      onMe={(next) => {
        setMe(next)
        // The site built its board before this change, so the page asks for it again.
        reload()
      }}
      onRetry={reload}
    />
  )
}

const BoardSkeleton = () => (
  <div role="status" data-lazy-fallback className="h-[420px] animate-pulse rounded-[24px] bg-muted">
    <span className="sr-only">Reading the leaderboard…</span>
  </div>
)

export function CommunityPage({
  me,
  boards,
  actions,
  onMe,
  onRetry,
}: {
  /** The reader's place: undefined while it is read, null when it couldn't be. */
  me: Me | null | undefined
  /** The public board: undefined while it is read, null when it couldn't be. */
  boards: Boards | null | undefined
  actions: CommunityActions
  onMe: (me: Me) => void
  onRetry: () => void
}) {
  const bot = useContext(HubBotContext) ?? GUIDE
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  const [githubRefusal, setGithubRefusal] = useState<string>()
  const [renameRefusal, setRenameRefusal] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")

  if (me === undefined) return <BoardSkeleton />

  const joined = me?.joined === true
  // Their own totals stand in wherever no tower says them.
  const towered = joined && boards && Object.values(boards).some((board) => rowOf(board, me.login))
  // A name Gots chose is the person's to change, whichever of the two names it is showing now: the
  // minted one, or the GitHub login they switched to (netlify/lib/community.ts, ADR 0208).
  const renameable = joined && (me.via === "google" || me.minted === true)
  // The login this account's own GitHub sign-in proved, where one has reached the board and it isn't
  // the name already shown.
  const github = joined && me.github && me.github !== me.login ? me.github : undefined

  const change = async (join: boolean) => {
    if (busy) return
    setBusy(true)
    setRefusal(undefined)
    try {
      onMe(join ? await actions.join() : await actions.leave())
    } catch (error) {
      setRefusal(wordsOf(error, "Couldn't change that"))
    } finally {
      setBusy(false)
    }
  }

  const showGithub = async () => {
    if (!github || busy) return
    setBusy(true)
    setGithubRefusal(undefined)
    try {
      onMe(await actions.rename(github))
    } catch (error) {
      setGithubRefusal(wordsOf(error, "Couldn't change that"))
    } finally {
      setBusy(false)
    }
  }

  const saveName = async () => {
    if (!joined || busy || !draft.trim()) return
    setBusy(true)
    setRenameRefusal(undefined)
    try {
      onMe(await actions.rename(draft.trim()))
      setEditing(false)
    } catch (error) {
      setRenameRefusal(wordsOf(error, "Couldn't change that"))
    } finally {
      setBusy(false)
    }
  }

  const closeName = () => {
    if (!busy) setEditing(false)
  }

  return (
    <>
      {boards === undefined ? (
        <BoardSkeleton />
      ) : boards === null ? (
        <Banner
          tone="error"
          actionKind="button"
          action={
            <button
              type="button"
              onClick={onRetry}
              className="h-11 rounded-full px-3 text-sm font-medium whitespace-nowrap hover:bg-accent"
            >
              Retry
            </button>
          }
        >
          Couldn’t read the leaderboard.
        </Banner>
      ) : (
        <Suspense fallback={<BoardSkeleton />}>
          <LeaderboardBoard boards={boards} standing={joined ? me : undefined} bot={bot} />
        </Suspense>
      )}
      <div className="mx-auto flex w-full max-w-[600px] flex-col gap-4">
        {me === null && <Banner tone="error">Couldn't read your community status.</Banner>}
        <SettingsSection title="">
          <SettingsRow
            icon={TrophyIcon}
            title="Join the leaderboard"
            sub={joined && !renameable ? `Shown as @${me.login}` : undefined}
            checked={joined}
            disabled={busy || me === null}
            onCheckedChange={(checked) => void change(checked)}
          />
          {refusal && (
            <p role="alert" className="px-4 pb-3 text-sm text-destructive-ink">
              {refusal}
            </p>
          )}
          {joined && renameable && (
            <SettingsRow
              icon={PenLineIcon}
              title="Name on the board"
              value={`@${me.login}`}
              onClick={() => {
                setDraft(me.login)
                setRenameRefusal(undefined)
                setEditing(true)
              }}
            />
          )}
          {github && (
            <SettingsRow
              icon={ExternalLinkIcon}
              title="Show your GitHub name instead"
              value={`@${github}`}
              sub="The name, picture and link GitHub has for you"
              disabled={busy}
              onClick={() => void showGithub()}
            />
          )}
          {github && githubRefusal && (
            <p role="alert" className="px-4 pb-3 text-sm text-destructive-ink">
              {githubRefusal}
            </p>
          )}
        </SettingsSection>
        {!joined ? (
          <SharingNotes />
        ) : !towered ? (
          <dl
            aria-label="Standing"
            className="grid grid-cols-3 gap-px overflow-hidden rounded-[20px] bg-border ring-1 ring-border"
          >
            {(
              [
                ["Today", me.totals.today],
                ["7 days", me.totals.week],
                ["30 days", me.totals.month],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex flex-col gap-1 bg-card px-5 py-4">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-xl font-medium tabular-nums">{format.format(value)}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <Presence>
        {joined && renameable && editing && (
          <BottomSheet label="Name on the board" onClose={closeName}>
            <h2 className="px-1 pb-1 text-center text-base font-semibold">Name on the board</h2>
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                void saveName()
              }}
            >
              <Input
                aria-label="Name"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                className="h-11"
              />
              {renameRefusal && (
                <p role="alert" className="px-1 text-sm text-destructive-ink">
                  {renameRefusal}
                </p>
              )}
              <div className="flex items-center gap-2">
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={closeName}
                  disabled={busy}
                  className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !draft.trim()}
                  className="h-11 rounded-full bg-primary px-5 font-medium whitespace-nowrap text-primary-foreground disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </form>
          </BottomSheet>
        )}
      </Presence>
    </>
  )
}
