import { useState } from "react"
import { useNavigate } from "react-router"
import { ExternalLinkIcon, TrophyIcon } from "lucide-react"

import { Banner, Refusal } from "@/components/banner"
import { EditCard, EditForm, ValueRow } from "@/components/settings-chrome"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import {
  LEADERBOARD_URL,
  joinCommunity,
  leaveCommunity,
  renameCommunity,
  useCommunity,
  type Me,
} from "@/lib/community"
import { useLarge } from "@/lib/media"
import { tell } from "@/lib/tell"
import { useRefusal } from "@/lib/use-refusal"
import { cn } from "@/lib/utils"

/** Where the name is edited on a phone: the screen the settings page pushes. */
export const BOARD_NAME_PATH = "/settings/community/name"

const SHARED = [
  "Your name on the board — your GitHub username, or a handle Gots makes up",
  "Tokens used per day, model and mode (plan, auto, accept edits, chat)",
  "Counts from the last 35 days, sent when you join and kept up to date by your bots' hosts",
]

const NEVER =
  "Never shared: messages, prompts, files, repos, projects, session titles or your email."

const format = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

/** What joining shares, and what never leaves the device; shown wherever the join is offered. */
export function SharingNotes({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 text-sm text-muted-foreground", className)}>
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

/**
 * The leaderboard's switch, in the one row both places that offer it draw: Settings, and the setup
 * step that asks the same question. `shownAs` is who the board would name, which the read decides and
 * the switch's own position does not.
 */
export function LeaderboardRow({
  id,
  checked,
  disabled,
  shownAs,
  onCheckedChange,
}: {
  id: string
  checked: boolean
  disabled?: boolean
  shownAs?: string
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-14 cursor-pointer items-center gap-4 rounded-3xl bg-card px-5 py-3 text-card-foreground ring-1 ring-foreground/10"
    >
      <TrophyIcon className="size-5 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-base">Join the leaderboard</span>
        {shownAs && (
          <span className="truncate text-sm text-muted-foreground">Shown as @{shownAs}</span>
        )}
      </span>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
    </label>
  )
}

/** Settings > Community: the leaderboard switch, on by default from setup and off here. */
export function CommunitySettings() {
  const { me, setMe } = useCommunity()
  const [busy, setBusy] = useState(false)
  const [naming, setNaming] = useState(false)
  const large = useLarge()
  const navigate = useNavigate()
  const joined = me?.joined === true
  // A name Gots chose is the person's to change, whichever of the two names it is showing now: the
  // minted one, or the GitHub login they switched to (netlify/lib/community.ts, ADR 0208).
  const renameable = joined && (me.via === "google" || me.minted === true)
  // The login this account's own GitHub sign-in proved, where one has reached the board and it isn't
  // the name already shown.
  const github = joined && me.github && me.github !== me.login ? me.github : undefined
  // A board that refuses the switch says so where the row is, not in passing: the words are the
  // board's own ("That name is taken"), and the row is what asked.
  const refusal = useRefusal(me?.joined ? me.login : undefined)

  const showGithub = async () => {
    if (!github) return
    setBusy(true)
    try {
      await refusal.write("Show the GitHub name", async () => setMe(await renameCommunity(github)))
    } finally {
      setBusy(false)
    }
  }

  const change = async (join: boolean) => {
    setBusy(true)
    try {
      setMe(join ? await joinCommunity() : await leaveCommunity())
    } catch (error) {
      tell.error(error instanceof Error && error.message ? error.message : "Couldn't change that")
    } finally {
      setBusy(false)
    }
  }

  if (me === undefined) return <Skeleton className="h-14 rounded-3xl" />

  return (
    <div className="flex flex-col gap-4">
      {me === null && <Banner tone="error">Couldn't read your community status.</Banner>}
      <LeaderboardRow
        id="community"
        checked={joined}
        disabled={busy || me === null}
        // A minted name has its own row below, where it can be changed; the switch says who it is
        // only where nothing else does.
        shownAs={joined && !renameable ? me.login : undefined}
        onCheckedChange={(checked) => void change(checked)}
      />
      {joined ? (
        <>
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-3xl bg-border ring-1 ring-foreground/10">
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
          {renameable && (
            <ValueRow
              title="Name on the board"
              value={`@${me.login}`}
              onClick={() => (large ? setNaming(true) : navigate(BOARD_NAME_PATH))}
            />
          )}
          {renameable && github && (
            // The login GitHub itself proved for this account: tapping makes the board show it, with
            // the picture and the profile link a login carries. The name row above puts it back.
            <div className="flex flex-col gap-1">
              <ValueRow
                title="Show your GitHub name instead"
                purpose={`@${github} — the name, picture and link GitHub has for you`}
                value={`@${github}`}
                busy={busy}
                onClick={() => void showGithub()}
              />
              <Refusal hold={refusal} />
            </div>
          )}
          {renameable && naming && large && (
            <EditCard title="Edit name" onClose={() => setNaming(false)}>
              <BoardNameForm
                login={me.login}
                surface="card"
                onSaved={(next) => {
                  setMe(next)
                  setNaming(false)
                }}
                onCancel={() => setNaming(false)}
              />
            </EditCard>
          )}
          <Button
            variant="outline"
            size="lg"
            className="h-11 rounded-full"
            nativeButton={false}
            render={<a href={LEADERBOARD_URL} target="_blank" rel="noreferrer" />}
          >
            View the leaderboard <ExternalLinkIcon />
          </Button>
        </>
      ) : (
        <SharingNotes className="px-2" />
      )}
    </div>
  )
}

/**
 * The board's name, edited in one field: the screen a phone pushes (`routes/community-name.tsx`), or
 * the card beside the page from 1024px. Nothing is written until Save, and the server's refusal — a
 * name a GitHub account holds, a name already on the board — is what the form says, since the board
 * is the one that knows.
 */
export function BoardNameForm({
  login,
  surface,
  onSaved,
  onCancel,
}: {
  login: string
  surface: "screen" | "card"
  onSaved: (me: Me) => void
  onCancel: () => void
}) {
  return (
    <EditForm
      label="Name"
      value={login}
      surface={surface}
      onSave={async (next) => onSaved(await renameCommunity(next))}
      onCancel={onCancel}
    />
  )
}
