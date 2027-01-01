/**
 * Settings › Community: the leaderboard switch, standing totals and the board name. Community is
 * offered only while an account is signed in, joins only when switched on here, and leaves the
 * account's name on the board across a sign-out (ADR 0295).
 */
import { ExternalLinkIcon, PenLineIcon, TrophyIcon } from "lucide-react"
import { useState } from "react"

import { Banner } from "@/components/banner"
import { GitHubMark } from "@/components/brand-marks"
import { Presence } from "@/components/presence"
import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { BottomSheet } from "@/components/sheets"
import { Input } from "@/components/ui/input"
import { providerOfUser } from "@/lib/account-device"
import { beginSignIn, useAccountSession } from "@/lib/account-session"
import {
  LEADERBOARD_URL,
  joinCommunity,
  leaveCommunity,
  renameCommunity,
  useCommunity,
} from "@/lib/community"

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
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  const [githubRefusal, setGithubRefusal] = useState<string>()
  const [renameRefusal, setRenameRefusal] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")

  if (!signedIn) return null
  if (me === undefined)
    return (
      <div role="status" className="sr-only">
        Reading your community status…
      </div>
    )

  const joined = me?.joined === true
  const needsDirectGitHub =
    !joined && account.session === "device" && providerOfUser(account.user) !== "google"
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
      setMe(join ? await joinCommunity() : await leaveCommunity())
    } catch (error) {
      setRefusal(wordsOf(error, "Couldn't change that"))
    } finally {
      setBusy(false)
    }
  }

  const signInGithub = () => {
    setRefusal(undefined)
    try {
      beginSignIn("github")
    } catch (error) {
      setRefusal(wordsOf(error, "Couldn’t start sign-in."))
    }
  }

  const showGithub = async () => {
    if (!github || busy) return
    setBusy(true)
    setGithubRefusal(undefined)
    try {
      setMe(await renameCommunity(github))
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
      setMe(await renameCommunity(draft.trim()))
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
      <div className="flex flex-col gap-4">
        {me === null && <Banner tone="error">Couldn't read your community status.</Banner>}
        <SettingsSection title="">
          <SettingsRow
            icon={TrophyIcon}
            title="Join the leaderboard"
            sub={
              joined && !renameable
                ? `Shown as @${me.login}`
                : needsDirectGitHub
                  ? "Sign in with GitHub directly to join"
                  : undefined
            }
            checked={joined}
            disabled={busy || me === null || needsDirectGitHub}
            onCheckedChange={(checked) => void change(checked)}
          />
          {needsDirectGitHub && me !== null && (
            <div className="px-4 pb-3">
              <button
                type="button"
                onClick={signInGithub}
                className="flex h-11 items-center justify-center gap-2.5 rounded-full bg-card px-4 text-sm font-medium whitespace-nowrap text-foreground ring-1 ring-border ring-inset transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <GitHubMark />
                Sign in with GitHub
              </button>
            </div>
          )}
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
        {joined ? (
          <>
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
            <a
              href={LEADERBOARD_URL}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium ring-1 ring-border hover:bg-accent"
            >
              View the leaderboard <ExternalLinkIcon className="size-4" aria-hidden />
            </a>
          </>
        ) : (
          <SharingNotes />
        )}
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
