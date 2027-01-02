/**
 * The community leaderboard: a tower a person, as tall as their tokens and coloured by model, with a
 * list for a quick read and the picked person's models beside it. It opens on the reader. It is given
 * its people, so the Community page hands it the live board and Storybook its samples.
 */
import { CrosshairIcon, HourglassIcon, Layers3Icon, ListIcon } from "lucide-react"
import { useState, type CSSProperties } from "react"

import {
  BOARD_ROWS,
  absenceOf,
  rowOf,
  type Absence,
  type Boards,
  type Standing,
} from "@/lib/community"
import { shownAround, tokenCeiling, totalOf, type ClimbPeriod } from "@/lib/leaderboard-climb"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { ClimbStage } from "./climb-stage"
import { Segmented } from "./segmented"

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "week", label: "7 days" },
  { value: "month", label: "30 days" },
] as const

const SPAN: Record<ClimbPeriod, string> = {
  today: "today",
  week: "in the last 7 days",
  month: "in the last 30 days",
}

const VIEWS = [
  { id: "towers", label: "Towers", icon: Layers3Icon },
  { id: "list", label: "List", icon: ListIcon },
] as const

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })
const exact = new Intl.NumberFormat("en")
const modelColor = (index: number) => (index < 5 ? `var(--chart-${index + 1})` : "var(--input)")

/** The words for a member with no tower in the period. */
function absenceWords(absence: Absence, period: ClimbPeriod, total: number): [string, string] {
  switch (absence) {
    case "pending":
      return [
        "Awaiting your first report",
        "Your tower appears after your host reports its first token total.",
      ]
    case "soon":
      return [
        "Your tower is on its way",
        "Your host has reported. The leaderboard updates every few minutes.",
      ]
    case "nothing":
      return [`Nothing counted for you ${SPAN[period]}`, "Try a longer period to find your tower."]
    case "below":
      return [
        `You’re below the top ${BOARD_ROWS}`,
        `You used ${exact.format(total)} tokens ${SPAN[period]}.`,
      ]
  }
}

export function LeaderboardBoard({
  boards,
  standing,
  bot,
}: {
  boards: Boards
  /** The reader's own name and totals, once they are a member. */
  standing?: Pick<Standing, "login" | "totals">
  bot: Bot
}) {
  const [period, setPeriod] = useState<ClimbPeriod>("week")
  const [picked, setPicked] = useState<string>()
  const [view, setView] = useState<"towers" | "list">("towers")
  const [angle, setAngle] = useState(0)

  const board = boards[period]
  const { people } = board
  const me = rowOf(board, standing?.login)
  const person = rowOf(board, picked) ?? me ?? people[0]
  const index = people.indexOf(person)
  const absence = standing && absenceOf(boards, period, standing)
  const notice = absence && absenceWords(absence, period, standing.totals[period])

  const everyone = new Set(Object.values(boards).flatMap((b) => b.people.map((p) => p.login)))
  const { first, size } = shownAround(people.length, index)
  // One person has only themselves to compare with, so every period shares one scale.
  const ceiling =
    everyone.size === 1
      ? tokenCeiling(...Object.values(boards))
      : tokenCeiling({ ...board, people: people.slice(first, first + size) })
  const alone = people.length === 1
  const nameOf = (login: string) => (login === me?.login ? "You" : login)
  const total = person ? totalOf(person.parts) : 0

  return (
    <div className="@container flex flex-col gap-4">
      <Segmented
        label="Period"
        options={PERIODS}
        value={period}
        onChange={setPeriod}
        className="w-full @2xl:w-68"
      />
      {notice && (
        <aside className="flex items-start gap-3 rounded-xl border border-border px-4 py-3.5">
          <HourglassIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div>
            <p className="text-sm font-semibold">{notice[0]}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{notice[1]}</p>
          </div>
        </aside>
      )}
      {!person ? (
        <p className="rounded-[24px] border border-border bg-(--band-board) px-5 py-16 text-center text-sm text-muted-foreground">
          No one has a count {SPAN[period]} yet.
        </p>
      ) : (
        <div className="grid items-start gap-5 @2xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] @2xl:gap-8">
          <section
            aria-label="Token chart"
            className="min-w-0 overflow-hidden rounded-[24px] border border-border bg-(--band-board)"
          >
            <div className="flex items-center justify-between gap-2 px-4 pt-3 @2xl:px-5">
              <div>
                <h2 className="text-sm font-semibold">Token totals</h2>
                {view === "towers" && (
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    Scale: 0–{compact.format(ceiling)}
                  </p>
                )}
              </div>
              <div
                role="group"
                aria-label="Chart view"
                className="flex gap-0.5 rounded-full bg-background p-0.5"
              >
                {VIEWS.map(({ id, label, icon: Icon }) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={view === id}
                    onClick={() => setView(id)}
                    className={cn(
                      "inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-xs font-medium",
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
                className="relative h-[260px] @2xl:h-[390px]"
                style={{ "--ax": "50%", "--ay": "48%" } as CSSProperties}
              >
                <ClimbStage
                  board={board}
                  ceiling={ceiling}
                  viewer={me?.login}
                  bot={bot}
                  shot="walk"
                  on={person.login}
                  raised
                  filled={false}
                  wide={false}
                  beside={false}
                  midway
                  onPick={setPicked}
                  onTouch={() => undefined}
                  angle={alone ? angle : 0}
                />
              </div>
            ) : (
              <ol
                aria-label="Token totals"
                className="max-h-[390px] min-h-[260px] overflow-y-auto p-3 @2xl:min-h-[390px]"
              >
                {people.map(({ login, parts }, i) => (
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
                      {!alone && (
                        <span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">{nameOf(login)}</span>
                      <span className="shrink-0 text-muted-foreground tabular-nums">
                        {exact.format(totalOf(parts))}
                        <span className="sr-only"> tokens</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-t border-border px-4 py-1 text-xs text-muted-foreground @2xl:px-5">
              <span>
                {alone
                  ? me
                    ? "You’re the only person in this period"
                    : "1 person in this period"
                  : people.length >= BOARD_ROWS
                    ? `Top ${BOARD_ROWS} in this period`
                    : `${people.length} people in this period`}
              </span>
              {alone && view === "towers" && (
                <button
                  type="button"
                  onClick={() => setAngle((n) => (n === 0 ? -56 : 0))}
                  className="min-h-11 font-medium whitespace-nowrap text-foreground"
                >
                  Rotate tower
                </button>
              )}
              {!alone && me && (
                <button
                  type="button"
                  disabled={person === me}
                  onClick={() => setPicked(me.login)}
                  className="inline-flex min-h-11 items-center gap-1.5 font-medium whitespace-nowrap text-foreground disabled:opacity-50"
                >
                  <CrosshairIcon aria-hidden className="size-3.5" /> Back to me
                </button>
              )}
            </div>
          </section>

          <section aria-label="Model breakdown" className="min-w-0 px-1 @2xl:px-0">
            <div
              aria-live="polite"
              className="flex items-baseline justify-between gap-4 border-b border-border pb-3.5"
            >
              <h2 className="truncate text-2xl font-semibold tracking-tight">
                {nameOf(person.login)}
              </h2>
              <p className="shrink-0 text-sm tabular-nums">
                <span title={exact.format(total)} className="font-semibold">
                  {compact.format(total)}
                </span>{" "}
                <span className="text-muted-foreground">tokens</span>
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">By model</h3>
              {!alone && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  Rank {index + 1} of {people.length}
                </span>
              )}
            </div>
            <ul className="mt-1.5 divide-y divide-border">
              {person.parts
                .map((n, i) => ({ n, i }))
                .filter(({ n }) => n > 0)
                .sort((one, other) => other.n - one.n)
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
            {!alone && view === "towers" && (
              <div role="group" aria-label="Explore people" className="mt-3 flex flex-wrap gap-1.5">
                {people.slice(first, first + size).map(({ login }) => (
                  <button
                    key={login}
                    type="button"
                    aria-pressed={login === person.login}
                    onClick={() => setPicked(login)}
                    className={cn(
                      "min-h-11 max-w-full truncate rounded-full border border-border px-3 text-xs font-medium",
                      login === person.login && "bg-muted",
                    )}
                  >
                    {nameOf(login)}
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
