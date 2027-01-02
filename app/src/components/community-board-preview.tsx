/** Storyboard for exploring the existing Community leaderboard, not its invitation. */
import { CrosshairIcon, HourglassIcon, Layers3Icon, ListIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { tokenCeiling, totalOf, type ClimbBoard, type ClimbPeriod } from "@/lib/leaderboard-climb"
import { cn } from "@/lib/utils"
import { BOTS } from "./bots"
import { ClimbStage } from "./climb-stage"
import { HubScope } from "./hub-scope"
import { BOARD } from "./leaderboard-invite-data"
import { Segmented } from "./segmented"

export type CommunityBoardMoment = "solo" | "community" | "pending"

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "week", label: "7 days" },
  { value: "month", label: "30 days" },
] as const
const VIEWER = "marlowe"
const PEERS = new Set(["tidepool", "kestrel", "lumen"])
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })
const exact = new Intl.NumberFormat("en")
const modelColor = (index: number) => (index < 5 ? `var(--chart-${index + 1})` : "var(--input)")

export function CommunityBoardPreview({ start = "community" }: { start?: CommunityBoardMoment }) {
  const [period, setPeriod] = useState<ClimbPeriod>("week")
  const [picked, setPicked] = useState(VIEWER)
  const [view, setView] = useState<"towers" | "list">("towers")
  const [angle, setAngle] = useState(0)
  const pending = start === "pending"
  const solo = start === "solo"
  const boards = useMemo(() => {
    const shown = ({ login }: { login: string }) =>
      (login === VIEWER && !pending) || (!solo && PEERS.has(login))
    const boardOf = (id: ClimbPeriod): ClimbBoard => ({
      models: BOARD[id].models,
      people: BOARD[id].people.filter(shown),
    })
    return { today: boardOf("today"), week: boardOf("week"), month: boardOf("month") }
  }, [pending, solo])
  const board = boards[period]
  // Alone, there is no one to compare with but yourself, so every period shares one scale.
  const ceiling = solo ? tokenCeiling(...Object.values(boards)) : tokenCeiling(board)
  const person = board.people.find((p) => p.login === picked) ?? board.people[0]
  const isYou = person.login === VIEWER
  const rank = board.people.indexOf(person) + 1
  const total = totalOf(person.parts)
  const name = isYou ? "You" : person.login

  return (
    <HubScope bot={BOTS[0]} className="h-full overflow-y-auto bg-background text-foreground">
      <main className="mx-auto max-w-[1120px] px-4 pt-[max(1.25rem,var(--safe-top))] pb-[max(1.25rem,var(--safe-bottom))] sm:px-8 sm:pt-10">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
          <div>
            <h1 className="text-[29px] leading-tight font-semibold tracking-tight sm:text-[38px]">
              Community leaderboard
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">Example data · Tokens by model</p>
          </div>
          <Segmented
            label="Period"
            options={PERIODS}
            value={period}
            onChange={setPeriod}
            className="w-full sm:w-68"
          />
        </header>

        {pending && (
          <aside className="mb-4 flex items-start gap-3 rounded-xl border border-border px-4 py-3.5">
            <HourglassIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <p className="text-sm font-semibold">Awaiting your first report</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Your tower appears after your host reports its first token total. You can explore
                the board now.
              </p>
            </div>
          </aside>
        )}

        <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] md:gap-8">
          <section
            aria-label="Token chart"
            className="min-w-0 overflow-hidden rounded-[24px] border border-border bg-(--band-board)"
          >
            <div className="flex items-center justify-between gap-2 px-4 pt-3 sm:px-5">
              <div>
                <h2 className="text-sm font-semibold">Token totals</h2>
                {view === "towers" && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Scale: 0–{exact.format(ceiling)}
                  </p>
                )}
              </div>
              <div
                role="group"
                aria-label="Chart view"
                className="flex gap-0.5 rounded-full bg-background p-0.5"
              >
                {(
                  [
                    { id: "towers", label: "Towers", icon: Layers3Icon },
                    { id: "list", label: "List", icon: ListIcon },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={view === id}
                    onClick={() => setView(id)}
                    className={cn(
                      "inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-medium",
                      view === id && "bg-muted",
                    )}
                  >
                    <Icon aria-hidden className="size-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {view === "towers" ? (
              <div
                className="relative h-[260px] sm:h-[390px]"
                style={{ "--ax": "50%", "--ay": "48%" } as React.CSSProperties}
              >
                <ClimbStage
                  board={board}
                  ceiling={ceiling}
                  viewer={VIEWER}
                  bot={BOTS[0]}
                  shot="walk"
                  on={person.login}
                  raised
                  filled={false}
                  wide={false}
                  beside={false}
                  midway
                  onPick={setPicked}
                  onTouch={() => {}}
                  angle={angle}
                />
              </div>
            ) : (
              <ol
                aria-label="Token totals"
                className="min-h-[260px] px-3 py-3 sm:min-h-[390px] sm:px-5"
              >
                {board.people.map(({ login, parts }, i) => (
                  <li key={login}>
                    <button
                      type="button"
                      aria-pressed={login === person.login}
                      onClick={() => setPicked(login)}
                      className={cn(
                        "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm hover:bg-background/65",
                        login === person.login && "bg-background",
                      )}
                    >
                      {!solo && (
                        <span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>
                      )}
                      <span className="flex-1 truncate font-medium">
                        {login === VIEWER ? "You" : login}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {exact.format(totalOf(parts))} tokens
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-t border-border px-4 py-1 text-xs text-muted-foreground sm:px-5">
              <span>
                {solo
                  ? "You’re the only person in this period."
                  : `${board.people.length} people in this period`}
              </span>
              {solo && view === "towers" && (
                <button
                  type="button"
                  onClick={() => setAngle((n) => (n === 0 ? -56 : 0))}
                  className="min-h-11 font-medium whitespace-nowrap text-foreground"
                >
                  Rotate tower
                </button>
              )}
              {!solo && !pending && (
                <button
                  type="button"
                  disabled={isYou}
                  onClick={() => setPicked(VIEWER)}
                  className="inline-flex min-h-11 items-center gap-1.5 font-medium whitespace-nowrap text-foreground disabled:opacity-50"
                >
                  <CrosshairIcon aria-hidden className="size-3.5" /> Back to me
                </button>
              )}
            </div>
          </section>

          <section aria-label="Model breakdown" className="min-w-0 px-1 md:px-0">
            <div
              aria-live="polite"
              className="flex items-baseline justify-between gap-4 border-b border-border pb-3.5"
            >
              <h2 className="truncate text-2xl font-semibold tracking-tight">{name}</h2>
              <p className="shrink-0 text-sm tabular-nums">
                <span title={exact.format(total)} className="font-semibold">
                  {compact.format(total)}
                </span>{" "}
                <span className="text-muted-foreground">tokens</span>
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">By model</h3>
              {!solo && (
                <span className="text-xs text-muted-foreground">
                  Rank {rank} of {board.people.length}
                </span>
              )}
            </div>
            <ul className="mt-1.5 divide-y divide-border">
              {person.parts
                .map((n, i) => ({ n, i }))
                .filter(({ n }) => n > 0)
                .sort((a, b) => b.n - a.n)
                .map(({ n, i }) => (
                  <li key={i} className="flex min-h-10 items-center gap-2 text-sm">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: modelColor(i) }}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {board.models[i] ?? "Other models"}
                    </span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {compact.format(n)}
                    </span>
                  </li>
                ))}
            </ul>
            {!solo && view === "towers" && (
              <div role="group" aria-label="Explore people" className="mt-3 flex flex-wrap gap-1.5">
                {board.people.map(({ login }) => (
                  <button
                    key={login}
                    type="button"
                    aria-pressed={login === person.login}
                    onClick={() => setPicked(login)}
                    className={cn(
                      "min-h-11 rounded-full border border-border px-3 text-xs font-medium",
                      login === person.login && "bg-muted",
                    )}
                  >
                    {login === VIEWER ? "You" : login}
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </HubScope>
  )
}
