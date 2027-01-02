/**
 * The leaderboard invitation once it is opened: the reader's three days as a staircase, their own
 * place as its next step, and the community's board standing past it to be climbed. It fills a phone;
 * from 1024 px it is a stage over the dimmed app with its words beside the world. Signing in is not
 * consent to publish (ADR 0295), so what goes public and Join are a step of their own after it.
 */
import { Dialog } from "@base-ui/react/dialog"
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  XIcon,
} from "lucide-react"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react"

import type { Provider } from "@/lib/account"
import { LEADERBOARD_URL } from "@/lib/community"
import { DAYS, YOU, totalOf, type ClimbBoard, type ClimbPeriod } from "@/lib/leaderboard-climb"
import { useShortLandscape } from "@/lib/media"
import { reducedMotion } from "@/lib/motion"
import { play } from "@/lib/sounds"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { GitHubMark, GoogleMark } from "./brand-marks"
import { ClimbPile } from "./climb-pile"
import { ClimbStage, type Shot } from "./climb-stage"
import { FloatButton } from "./float-button"
import { HubScope } from "./hub-scope"
import { useOverlayOpen } from "./overlay"
import { useDevice } from "./responsive"
import { Segmented } from "./segmented"

export type ClimbStep = "arrive" | "board" | "signin" | "share" | "joined" | "refused"

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "week", label: "7 days" },
  { value: "month", label: "30 days" },
] as const

const SPAN: Record<ClimbPeriod, string> = {
  today: "today",
  week: "in 7 days",
  month: "in 30 days",
}

const PROVIDERS: { id: Provider; label: string; mark: ReactNode }[] = [
  { id: "github", label: "Sign in with GitHub", mark: <GitHubMark /> },
  { id: "google", label: "Sign in with Google", mark: <GoogleMark /> },
]

/** How long the whole board is looked over before the walk begins, and the last look at it. */
const OVERVIEW_MS = 1700
const JOINED_MS = 2300

const PILL =
  "flex h-12 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold whitespace-nowrap"
const PRIMARY = "bg-primary text-primary-foreground hover:bg-primary/90"
const QUIET = "bg-background font-medium ring-1 ring-border ring-inset hover:bg-accent"

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

interface ClimbProps {
  step: ClimbStep
  board: Record<ClimbPeriod, ClimbBoard>
  bot: Bot
  /** The name the board gave the reader, once they joined. */
  login: string
  /** How they signed in, which decides the name the board can show. */
  provider: Provider
  /** The box of the card it grows out of. */
  from?: DOMRect
  onStep: (step: ClimbStep) => void
  onSignIn: (provider: Provider) => void
  onJoin: () => void
  onLater: () => void
  onDone: () => void
  onClose: () => void
}

export function LeaderboardClimb(props: ClimbProps) {
  const { step, board, bot, login, provider, from, onStep, onClose } = props
  const wide = useDevice() !== "phone"
  // A phone held sideways still fills the screen, with its words beside the world.
  const beside = useShortLandscape() || wide
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const { open, closing, onOpenChange } = useOverlayOpen(onClose)
  const heading = useRef<HTMLHeadingElement>(null)
  const [midway] = useState(step !== "arrive")
  const [period, setPeriod] = useState<ClimbPeriod>("week")
  const { people } = board[period]
  const last = people[people.length - 1]?.login
  const [picked, setPicked] = useState(last)
  const [day, setDay] = useState(0)
  // The whole board is shown once, as it first rises and again after joining.
  const [over, setOver] = useState(false)

  // Someone on one period's board may not be on the next.
  const at = people.some((p) => p.login === picked) ? picked : last
  const rank = people.findIndex((p) => p.login === at)

  // Set as the frame lands in the page, before its first paint, so it opens from the card's own box.
  const seat = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el || !from) return
      const box = el.getBoundingClientRect()
      const sides = [
        from.top - box.top,
        box.right - from.right,
        box.bottom - from.bottom,
        from.left - box.left,
      ].map((n) => `${Math.max(0, n)}px`)
      el.style.setProperty("--from", `inset(${sides.join(" ")} round 24px)`)
    },
    [from],
  )

  useEffect(() => heading.current?.focus({ preventScroll: true }), [step])

  useEffect(() => {
    if (step !== "arrive") return
    const still = reducedMotion()
    const timers = DAYS.slice(1).map((_, i) =>
      setTimeout(() => setDay(i + 1), still ? 0 : 1000 + i * 620),
    )
    return () => timers.forEach(clearTimeout)
  }, [step])

  useEffect(() => {
    if (!over) return
    const t = setTimeout(() => setOver(false), reducedMotion() ? 0 : OVERVIEW_MS)
    return () => clearTimeout(t)
  }, [over])

  useEffect(() => {
    if (step !== "joined") return
    play("achievement")
    if (midway) return
    const t = setTimeout(() => setOver(true), reducedMotion() ? 0 : JOINED_MS)
    return () => clearTimeout(t)
  }, [step, midway])

  const pick = (next: string) => {
    setOver(false)
    setPicked(next)
    play("select")
  }
  const walk = (by: number) => {
    const next = people[rank + by]
    if (next) pick(next.login)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (step !== "board" || (event.target as Element).closest("[role=tablist]")) return
    const by = { ArrowRight: -1, ArrowUp: -1, ArrowLeft: 1, ArrowDown: 1 }[event.key]
    if (!by) return
    event.preventDefault()
    walk(by)
  }

  const shots: Record<ClimbStep, Shot> = {
    arrive: "arrive",
    board: "walk",
    signin: "place",
    share: "share",
    joined: "joined",
    refused: "refused",
  }
  const on =
    step === "arrive"
      ? DAYS[day]
      : step === "refused"
        ? DAYS[2]
        : step === "board"
          ? over
            ? DAYS[2]
            : (at ?? YOU)
          : YOU

  return (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      <Dialog.Root open={open} modal onOpenChange={onOpenChange}>
        <Dialog.Portal
          container={host}
          keepMounted
          data-closing={closing || undefined}
          className="contents"
        >
          <Dialog.Backdrop
            forceRender
            className="m-scrim absolute inset-0 z-30 overflow-hidden overscroll-contain bg-black/32"
          />
          <Dialog.Popup
            aria-label="Community leaderboard"
            aria-modal="true"
            initialFocus={heading}
            onKeyDown={onKeyDown}
            className={cn("absolute z-30 outline-none", wide ? "inset-6" : "inset-0")}
          >
            <HubScope bot={bot} className="size-full text-foreground">
              <div
                ref={seat}
                className="climb-frame climb-sky relative size-full overflow-hidden"
                style={
                  {
                    "--ax": beside ? "66%" : "50%",
                    "--ay": beside ? "58%" : "42%",
                    "--climb-round": wide ? "32px" : "0px",
                    borderRadius: "var(--climb-round)",
                  } as CSSProperties
                }
              >
                <ClimbStage
                  board={board[period]}
                  bot={bot}
                  shot={over ? "overview" : shots[step]}
                  on={on}
                  raised={step !== "arrive"}
                  filled={step === "share" || step === "joined"}
                  name={step === "joined" ? login : undefined}
                  asleep={step === "refused"}
                  wide={wide}
                  beside={beside}
                  midway={midway}
                  onPick={pick}
                  onTouch={() => setOver(false)}
                />
                <header className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-3 pt-[calc(var(--safe-top)+0.5rem)] lg:px-5 lg:pt-5 [&>*]:pointer-events-auto">
                  <span className="size-12 shrink-0">
                    {step === "signin" && (
                      <FloatButton aria-label="Back to the board" onClick={() => onStep("board")}>
                        <ArrowLeftIcon />
                      </FloatButton>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 justify-center">
                    {step === "board" && (
                      <Segmented
                        label="Period"
                        options={PERIODS}
                        value={period}
                        onChange={setPeriod}
                        className="w-full max-w-[280px] shadow-sm"
                      />
                    )}
                  </span>
                  <FloatButton aria-label="Close" onClick={() => onOpenChange(false)}>
                    <XIcon />
                  </FloatButton>
                </header>
                <div
                  className={cn(
                    "pointer-events-none absolute flex flex-col",
                    wide
                      ? "inset-y-0 left-0 w-[41%] max-w-[500px] justify-center pr-4 pl-10 xl:pl-14"
                      : beside
                        ? "inset-y-0 left-0 w-1/2 justify-center pl-[max(1.5rem,env(safe-area-inset-left))] text-center"
                        : "inset-x-0 bottom-0 bg-linear-to-t from-background from-70% to-transparent px-4 pt-16 pb-[max(1rem,var(--safe-bottom))] text-center",
                  )}
                >
                  <div
                    key={step}
                    className="climb-words flex flex-col [&_[role=list]]:pointer-events-auto [&_a]:pointer-events-auto [&_button]:pointer-events-auto"
                  >
                    <Words
                      {...props}
                      wide={wide}
                      provider={provider}
                      heading={heading}
                      period={period}
                      models={board[period].models}
                      person={people[rank]}
                      rank={rank}
                      count={people.length}
                      onWalk={walk}
                      onBoard={() => {
                        setOver(true)
                        onStep("board")
                      }}
                    />
                  </div>
                </div>
              </div>
            </HubScope>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}

interface WordsProps extends ClimbProps {
  wide: boolean
  heading: React.RefObject<HTMLHeadingElement | null>
  period: ClimbPeriod
  models: string[]
  person?: ClimbBoard["people"][number]
  rank: number
  count: number
  onWalk: (by: number) => void
  onBoard: () => void
}

/** A step's words and its buttons: under the world on a phone, beside it on a wide screen. */
function Words(props: WordsProps) {
  const { step, heading, wide, provider } = props
  const title = (words: string) => (
    <h2
      ref={heading}
      tabIndex={-1}
      className="text-[32px] leading-[1.08] font-semibold tracking-tight text-balance outline-none lg:text-5xl [@media(max-height:560px)]:text-2xl"
    >
      {words}
    </h2>
  )
  const line = (words: string) => (
    <p className="mt-2 text-[15px] text-pretty text-muted-foreground lg:mt-4 lg:text-lg">{words}</p>
  )
  const foot = "mt-6 grid gap-2 lg:mt-8 lg:max-w-[360px]"
  switch (step) {
    case "arrive":
      return (
        <>
          {title("Three days in")}
          {line("Your next step is the community leaderboard.")}
          <div className={foot}>
            <button type="button" onClick={props.onBoard} className={cn(PILL, PRIMARY)}>
              See who’s on it
            </button>
          </div>
        </>
      )
    case "board":
      return <BoardWords {...props} />
    case "signin":
      return (
        <>
          {title("This one’s open")}
          {line("Sign in to make it yours.")}
          <div className={foot}>
            {PROVIDERS.map(({ id, label, mark }) => (
              <button
                key={id}
                type="button"
                onClick={() => props.onSignIn(id)}
                className={cn(PILL, QUIET, "gap-2.5")}
              >
                {mark}
                {label}
              </button>
            ))}
          </div>
        </>
      )
    case "share":
      return (
        <>
          {title("Only four things go up")}
          {line(
            `${provider === "github" ? "Your GitHub username" : "A name Gots makes up"}, and your tokens per day by model and mode, from the last 35 days on.`,
          )}
          <p className="mt-4 text-sm font-semibold lg:mt-8 [@media(max-height:560px)]:mt-2">
            The rest can’t cross. Try it.
          </p>
          <ClimbPile />
          <div className={cn(foot, "mt-4 grid-cols-2 lg:mt-6")}>
            <button type="button" onClick={props.onLater} className={cn(PILL, QUIET)}>
              Not now
            </button>
            <button
              type="button"
              data-sound="none"
              onClick={props.onJoin}
              className={cn(PILL, PRIMARY)}
            >
              Join
            </button>
          </div>
        </>
      )
    case "joined":
    case "refused":
      return (
        <>
          {title(step === "joined" ? "You’re in" : "Sign-ups are by invitation")}
          {line(
            step === "joined"
              ? "Your first count arrives with your host’s next report."
              : "This account isn’t invited yet. Everything else works without one.",
          )}
          <div className={cn(foot, wide ? "grid-cols-[1.4fr_1fr]" : "grid-cols-2")}>
            <a
              href={LEADERBOARD_URL}
              target="_blank"
              rel="noreferrer"
              className={cn(PILL, QUIET, "px-3")}
            >
              Open the board <ExternalLinkIcon aria-hidden className="size-4" />
            </a>
            <button type="button" onClick={props.onDone} className={cn(PILL, PRIMARY)}>
              Done
            </button>
          </div>
        </>
      )
  }
}

/** Who the bot is standing on: their place, their tokens, and the models that made them. */
function BoardWords({
  wide,
  heading,
  person,
  period,
  models,
  rank,
  count,
  onWalk,
  onStep,
}: WordsProps) {
  const total = person ? totalOf(person.parts) : 0
  const used = (person?.parts ?? [])
    .map((n, i) => ({ name: models[i] ?? "Others", share: n / (total || 1), i }))
    .filter((part) => part.share >= 0.005)
    .sort((a, b) => b.share - a.share)
    .slice(0, 3)
  // Either side of the name on a phone; beside the button where the words stand alone.
  const down = (
    <WalkButton label={`Down to number ${rank + 2}`} off={rank >= count - 1} go={() => onWalk(1)}>
      <ChevronLeftIcon />
    </WalkButton>
  )
  const up = (
    <WalkButton label={`Up to number ${rank}`} off={rank <= 0} go={() => onWalk(-1)}>
      <ChevronRightIcon />
    </WalkButton>
  )
  return (
    <>
      <div className="flex items-center gap-2">
        {!wide && down}
        <div className="min-w-0 flex-1">
          <h2
            ref={heading}
            tabIndex={-1}
            aria-live="polite"
            className="text-[26px] leading-tight font-semibold tracking-tight outline-none lg:text-5xl"
          >
            {person ? (
              <>
                <span className="sr-only">Number {rank + 1}: </span>
                <span key={person.login} className="climb-words block">
                  <span className="block truncate">{person.login}</span>
                </span>
              </>
            ) : (
              "No one is on it yet"
            )}
          </h2>
          {person && (
            <p className="mt-1 text-[15px] text-muted-foreground lg:mt-3 lg:text-lg">
              <Count value={compact.format(total)} /> tokens {SPAN[period]}
            </p>
          )}
        </div>
        {!wide && up}
      </div>
      <ul
        aria-label="Top models"
        className="mt-3 flex min-h-5 flex-wrap justify-center gap-x-4 gap-y-1 text-[13px] lg:mt-6 lg:flex-col lg:gap-2.5 lg:text-[15px]"
      >
        {used.map((part, n) => (
          <li
            key={part.name}
            className={cn(
              "flex min-w-0 items-center gap-1.5 lg:gap-2.5",
              n === 2 && "max-lg:hidden",
            )}
          >
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: part.i < 5 ? `var(--chart-${part.i + 1})` : "var(--input)" }}
            />
            <span className="truncate">{part.name}</span>
            <span className="text-muted-foreground tabular-nums">
              {Math.round(part.share * 100)}%
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex items-center gap-2 lg:mt-8">
        <button
          type="button"
          onClick={() => onStep("signin")}
          className={cn(PILL, PRIMARY, "flex-1 lg:max-w-[260px]")}
        >
          Take your place
        </button>
        {wide && down}
        {wide && up}
      </div>
    </>
  )
}

function WalkButton({
  label,
  off,
  go,
  children,
}: {
  label: string
  off: boolean
  go: () => void
  children: ReactNode
}) {
  return (
    <FloatButton
      aria-label={off ? "No one further" : label}
      aria-disabled={off || undefined}
      data-sound="none"
      onClick={off ? undefined : go}
      className={cn("transition-opacity", off && "opacity-35")}
    >
      {children}
    </FloatButton>
  )
}

/** A short count whose digits roll to their next value. */
function Count({ value }: { value: string }) {
  const marks = [...value]
  return (
    <span className="font-semibold text-foreground tabular-nums">
      <span className="sr-only">{value}</span>
      <span aria-hidden className="inline-flex items-baseline leading-none">
        {marks.map((mark, i) => {
          // Keyed from the right, so a digit keeps its place as the count gains one.
          const key = marks.length - i
          if (!/\d/.test(mark)) return <span key={`${key}${mark}`}>{mark}</span>
          return (
            <span key={key} className="climb-digit" style={{ "--d": mark } as CSSProperties}>
              <span>
                {"0123456789".split("").map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
            </span>
          )
        })}
      </span>
    </span>
  )
}
