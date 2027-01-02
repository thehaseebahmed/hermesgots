/**
 * Settings › Community: the reader's own place over the live leaderboard. One row opens a sheet, which
 * says what joining shares before it joins, or holds a member's name and the way off the board.
 * Community is offered only while an account is signed in, and signing in joins nothing (ADR 0295).
 */
import { ExternalLinkIcon, PenLineIcon, TrophyIcon } from "lucide-react"
import { lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from "react"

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
import { cn } from "@/lib/utils"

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

/** What the sheet is for: the reader's place, its name, or the question before joining or leaving. */
type Sheet = "join" | "place" | "name" | "leave"

const TITLES: Record<Sheet, string> = {
  join: "Join the leaderboard?",
  place: "Your place",
  name: "Name on the board",
  leave: "Leave the leaderboard?",
}

const PILL =
  "h-11 rounded-full px-5 font-medium whitespace-nowrap disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"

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
  const [sheet, setSheet] = useState<Sheet>()
  const [draft, setDraft] = useState("")
  const heading = useRef<HTMLHeadingElement>(null)
  // The button that changed the sheet's page went with the page before.
  useEffect(() => heading.current?.focus(), [sheet])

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

  const open = (next?: Sheet) => {
    if (busy) return
    setRefusal(undefined)
    setSheet(next)
  }
  /** Asks the site for a change, and keeps the sheet up with the site's words when it refuses. */
  const ask = async (change: () => Promise<Me>) => {
    if (busy) return
    setBusy(true)
    setRefusal(undefined)
    try {
      onMe(await change())
      setSheet(undefined)
    } catch (error) {
      setRefusal(wordsOf(error, "Couldn't change that"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {me === null ? (
        <Banner tone="error">Couldn't read your community status.</Banner>
      ) : (
        <section
          aria-label="Your place"
          className="flex items-center gap-3 rounded-[20px] py-2.5 pr-2.5 pl-4 ring-1 ring-border"
        >
          <TrophyIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <p className={cn("min-w-0 flex-1 text-[15px] font-medium", joined && "truncate")}>
            {joined ? `@${me.login}` : "You’re not on the leaderboard"}
          </p>
          <button
            type="button"
            onClick={() => open(joined ? "place" : "join")}
            className={cn(
              PILL,
              joined
                ? "ring-1 ring-border ring-inset hover:bg-accent"
                : "bg-primary text-primary-foreground",
            )}
          >
            {joined ? "Manage" : "Join"}
          </button>
        </section>
      )}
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
      {joined && !towered && (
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
      )}
      <Presence>
        {sheet && (
          <BottomSheet label={TITLES[sheet]} onClose={() => open()} initialFocus={heading}>
            <h2
              ref={heading}
              tabIndex={-1}
              className="px-1 pb-1 text-center text-base font-semibold outline-none"
            >
              {TITLES[sheet]}
            </h2>
            {sheet === "join" && (
              <>
                <SharingNotes />
                <Foot refusal={refusal}>
                  <Cancel busy={busy} onClick={() => open()} />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void ask(actions.join)}
                    className={cn(PILL, "bg-primary text-primary-foreground")}
                  >
                    Join
                  </button>
                </Foot>
              </>
            )}
            {sheet === "place" && joined && (
              <>
                {!renameable && (
                  <p className="px-1 pb-1 text-center text-[15px] text-muted-foreground">
                    Shown as @{me.login}, your GitHub name
                  </p>
                )}
                {(renameable || github) && (
                  <SettingsSection title="">
                    {renameable && (
                      <SettingsRow
                        icon={PenLineIcon}
                        title="Name on the board"
                        value={`@${me.login}`}
                        onClick={() => {
                          setDraft(me.login)
                          open("name")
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
                        onClick={() => void ask(() => actions.rename(github))}
                      />
                    )}
                  </SettingsSection>
                )}
                <Foot refusal={refusal}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => open("leave")}
                    className={cn(
                      PILL,
                      "flex-1 text-destructive-ink ring-1 ring-border ring-inset",
                    )}
                  >
                    Leave the leaderboard
                  </button>
                </Foot>
              </>
            )}
            {sheet === "leave" && (
              <>
                <p className="px-1 text-center text-[15px] text-pretty text-muted-foreground">
                  Your name, tower and counts come off the public board. You can join again any
                  time.
                </p>
                <Foot refusal={refusal}>
                  <Cancel busy={busy} onClick={() => open("place")} />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void ask(actions.leave)}
                    className={cn(PILL, "bg-destructive text-background")}
                  >
                    Leave
                  </button>
                </Foot>
              </>
            )}
            {sheet === "name" && (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  if (draft.trim()) void ask(() => actions.rename(draft.trim()))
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
                <Foot refusal={refusal}>
                  <Cancel busy={busy} onClick={() => open("place")} />
                  <button
                    type="submit"
                    disabled={busy || !draft.trim()}
                    className={cn(PILL, "bg-primary text-primary-foreground")}
                  >
                    Save
                  </button>
                </Foot>
              </form>
            )}
          </BottomSheet>
        )}
      </Presence>
    </>
  )
}

/** A sheet's buttons, under the site's own words when it turned the last press down. */
function Foot({ refusal, children }: { refusal?: string; children: ReactNode }) {
  return (
    <>
      {refusal && (
        <p role="alert" className="px-1 pt-2 text-sm text-destructive-ink">
          {refusal}
        </p>
      )}
      <div className="flex items-center justify-end gap-2 pt-3">{children}</div>
    </>
  )
}

const Cancel = ({ busy, onClick }: { busy: boolean; onClick: () => void }) => (
  <button type="button" onClick={onClick} disabled={busy} className={cn(PILL, "hover:bg-accent")}>
    Cancel
  </button>
)
