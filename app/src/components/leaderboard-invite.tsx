/**
 * The leaderboard invitation: the card a reader meets on their third day, and the sheet it opens.
 * Signing in is not consent to publish anything (ADR 0295), so what goes on the board and the Join
 * button stand in a step of their own, after the sign-in.
 */
import { ExternalLinkIcon, TrophyIcon } from "lucide-react"
import { useEffect, useRef, type ReactNode } from "react"

import type { Provider } from "@/lib/account"
import { LEADERBOARD_URL } from "@/lib/community"
import { cn } from "@/lib/utils"
import { GitHubMark, GoogleMark } from "./brand-marks"
import { SharingNotes } from "./community-settings"
import { BottomSheet } from "./sheets"

export type InviteStep = "signin" | "share" | "joined" | "refused"

/** One person's week: their tokens by model, most first. */
export interface BoardPerson {
  login: string
  models: number[]
}

const PROVIDERS: { id: Provider; label: string; mark: ReactNode }[] = [
  { id: "github", label: "Sign in with GitHub", mark: <GitHubMark /> },
  { id: "google", label: "Sign in with Google", mark: <GoogleMark /> },
]

const SERIES = ["bg-(--chart-1)", "bg-(--chart-2)", "bg-(--chart-3)"]

const tokens = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

const totalOf = (person: BoardPerson) => person.models.reduce((sum, n) => sum + n, 0)

const PILL =
  "flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap"
const PRIMARY = "bg-primary text-primary-foreground hover:bg-primary/90"
const QUIET = "font-medium hover:bg-accent"

/** The card on the box's edge. The chat and the box under it keep working while it stands. */
export function LeaderboardInvite({
  onOpen,
  onLater,
}: {
  onOpen: () => void
  onLater: () => void
}) {
  return (
    <section
      aria-label="Community leaderboard"
      className="flex flex-col gap-3 rounded-3xl bg-(--band-board) p-4 shadow-lg ring-1 ring-border"
    >
      <div className="flex items-center gap-3">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-background text-info-ink">
          <TrophyIcon aria-hidden className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] leading-snug font-semibold">Three days in</h2>
          <p className="text-sm text-pretty">See how you compare on the community leaderboard.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onLater} className={cn(PILL, QUIET)}>
          Not now
        </button>
        <button type="button" onClick={onOpen} className={cn(PILL, PRIMARY)}>
          Take a look
        </button>
      </div>
    </section>
  )
}

function PersonRow({ rank, person, most }: { rank: number; person: BoardPerson; most: number }) {
  const total = totalOf(person)
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <span className="w-4 shrink-0 text-center text-sm font-semibold tabular-nums">{rank}</span>
      <Initial name={person.login} />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-2 text-sm">
          <span className="truncate font-medium">{person.login}</span>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {tokens.format(total)}
            <span className="sr-only"> tokens</span>
          </span>
        </span>
        <span
          aria-hidden
          className="flex h-1.5 gap-0.5 overflow-hidden rounded-full"
          style={{ width: `${(total / most) * 100}%` }}
        >
          {person.models.map((n, i) => (
            <span key={SERIES[i]} className={SERIES[i]} style={{ flexGrow: n }} />
          ))}
        </span>
      </span>
    </li>
  )
}

function Initial({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold uppercase"
    >
      {name.slice(0, 1)}
    </span>
  )
}

/** The top of this week's board, then the reader's own row: open until they join, theirs after. */
function BoardSlice({ people, login }: { people: BoardPerson[]; login?: string }) {
  const most = Math.max(...people.map(totalOf))
  return (
    <div className="flex flex-col gap-2">
      <ol aria-label="Top tokens this week" className="flex flex-col">
        {people.map((person, i) => (
          <PersonRow key={person.login} rank={i + 1} person={person} most={most} />
        ))}
      </ol>
      <div
        className={cn(
          "flex min-h-14 items-center gap-3 rounded-2xl border px-3 py-2",
          login ? "border-transparent bg-(--band-board)" : "border-dashed border-input",
        )}
      >
        <span aria-hidden className="w-4 shrink-0 text-center text-sm text-muted-foreground">
          –
        </span>
        {login ? (
          <Initial name={login} />
        ) : (
          <span
            aria-hidden
            className="size-9 shrink-0 rounded-full border border-dashed border-input"
          />
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{login ?? "You"}</span>
      </div>
    </div>
  )
}

function BoardLink() {
  return (
    <a
      href={LEADERBOARD_URL}
      target="_blank"
      rel="noreferrer"
      className={cn(PILL, QUIET, "ring-1 ring-border ring-inset")}
    >
      View leaderboard <ExternalLinkIcon aria-hidden className="size-4" />
    </a>
  )
}

const HEADS: Record<InviteStep, { title: string; sub: string }> = {
  signin: { title: "This week’s leaderboard", sub: "Sign in to take your place." },
  share: { title: "Join the leaderboard?", sub: "This is public. Leave any time in Settings." },
  joined: { title: "You’re in", sub: "Your row appears after your host’s next report." },
  refused: {
    title: "Sign-ups are by invitation",
    sub: "This account isn’t invited yet. Everything else works without one.",
  },
}

/** The sheet over the chat, one step at a time. Closing it decides nothing; its buttons do. */
export function LeaderboardSheet({
  step,
  people,
  login,
  onSignIn,
  onJoin,
  onLater,
  onDone,
  onClose,
}: {
  step: InviteStep
  people: BoardPerson[]
  /** The name the board gave the reader, once they joined. */
  login?: string
  onSignIn: (provider: Provider) => void
  onJoin: () => void
  onLater: () => void
  onDone: () => void
  onClose: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  // A step replaces the button that was pressed, so focus moves to what took its place.
  useEffect(() => heading.current?.focus(), [step])
  const { title, sub } = HEADS[step]
  return (
    <BottomSheet label={title} onClose={onClose} initialFocus={heading} className="lg:pt-6">
      <div className="px-1 text-center">
        <h2
          ref={heading}
          tabIndex={-1}
          className="text-xl font-semibold tracking-tight text-balance outline-none"
        >
          {title}
        </h2>
        <p className="mt-1 text-sm text-balance text-muted-foreground">{sub}</p>
      </div>
      {(step === "signin" || step === "joined") && (
        <div className="py-2">
          <BoardSlice people={people} login={step === "joined" ? login : undefined} />
        </div>
      )}
      {step === "signin" &&
        PROVIDERS.map(({ id, label, mark }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSignIn(id)}
            className={cn(PILL, QUIET, "gap-2.5 bg-card ring-1 ring-border ring-inset")}
          >
            {mark}
            {label}
          </button>
        ))}
      {step === "share" && (
        <>
          <div className="py-3">
            <SharingNotes />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onLater} className={cn(PILL, QUIET)}>
              Not now
            </button>
            <button type="button" onClick={onJoin} className={cn(PILL, PRIMARY)}>
              Join
            </button>
          </div>
        </>
      )}
      {(step === "joined" || step === "refused") && (
        <div className="grid grid-cols-2 gap-2 pt-2">
          <BoardLink />
          <button type="button" onClick={onDone} className={cn(PILL, PRIMARY)}>
            Done
          </button>
        </div>
      )}
    </BottomSheet>
  )
}
