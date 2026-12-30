/**
 * Settings › Developer › Speed test, as drawn. A test answers in three steps, each a card: who won
 * and by how much, the rounds as a grid with each one's best lit, and every figure with its leader,
 * which opens to the whole comparison. While it runs the same cards fill in, so the grid is the
 * progress. Everything comes from the props; `speed-test-settings.tsx` reads the host.
 */
import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CpuIcon,
  LayersIcon,
  MinusIcon,
  PlusIcon,
  RepeatIcon,
  TimerIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import type { ModelMenu } from "@/chat-next/api"
import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { ProviderMark } from "@/components/provider-marks"
import { Segmented } from "@/components/segmented"
import { BottomSheet } from "@/components/sheets"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { ModelChoice } from "@/lib/db"
import { momentWords } from "@/lib/format"
import {
  concurrencyEnd,
  contestantNames,
  figuresOf,
  lineup,
  MAX_CONTESTANTS,
  MAX_RUNS,
  modelKey,
  providerName,
  runningWords,
  sameChoice,
  SESSION_WORDS,
  sessionCount,
  sessionLine,
  standings,
  stateWords,
  testTitle,
  toggle,
  winner,
  type Figure,
  type SpeedDraft,
  type SpeedSession,
  type SpeedTest,
} from "@/lib/speed-test"
import { plural } from "@/lib/tools"
import { cn } from "@/lib/utils"

type Menu = ModelMenu | null | undefined

const MODES = [
  { value: "one", label: "One at a time" },
  { value: "side", label: "Side by side" },
] as const

const MOMENT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
}

const when = (test: SpeedTest) => momentWords(test.created_at * 1000, undefined, MOMENT)

function Mark({ slug, name, large }: { slug: string; name: string; large?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-muted",
        large ? "size-12 rounded-2xl" : "size-9 rounded-xl",
      )}
    >
      <ProviderMark slug={slug} name={name} className={large ? "size-6" : "size-4.5"} />
    </span>
  )
}

/** A bar to scale. The one that leads is green; the rest are grey. */
function Bar({ share, best }: { share: number; best: boolean }) {
  return (
    <span className="block h-2 rounded-full bg-muted" aria-hidden>
      <span
        className={cn(
          "block h-2 rounded-full transition-[width] duration-500 motion-reduce:transition-none",
          best ? "bg-success" : "bg-muted-foreground/45",
        )}
        style={{ width: share > 0 ? `max(0.5rem, ${share * 100}%)` : 0 }}
      />
    </span>
  )
}

// --- who won ------------------------------------------------------------------------------------

/** The top of the card: the winner and its score, or how far a running test has come. */
function Headline({ test, names }: { test: SpeedTest; names: string[] }) {
  const { final, won } = test.scores
  const running = test.state === "running"
  const first = winner(test)
  const closed = test.scores.rounds.filter((one) => one.scores.some((n) => n !== null)).length
  if (running || first === undefined) {
    const lone = test.contestants.length === 1
    const passed = test.contestants.reduce((n, one) => n + one.summary.passed, 0)
    const title = running
      ? runningWords(test)
      : lone && passed
        ? names[0]
        : passed
          ? closed
            ? "A tie"
            : stateWords(test)
          : "Nothing passed"
    const probing = running && test.probing != null ? names[test.probing] : undefined
    return (
      <div className="flex items-center gap-3 p-4" aria-live="polite">
        {running ? (
          <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-success/15 text-success-ink">
            <Spinner className="size-5" />
          </span>
        ) : (
          lone && <Mark slug={test.contestants[0].provider} name={names[0]} large />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xl font-semibold">{title}</span>
          <span className="block truncate text-sm text-muted-foreground tabular-nums">
            {probing ??
              (running
                ? `${test.done} of ${test.total} sessions done`
                : `${passed} of ${test.done} sessions passed`)}
          </span>
        </span>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-3 p-4" data-speed-winner>
      <Mark slug={test.contestants[first].provider} name={names[first]} large />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xl font-semibold">{names[first]}</span>
        <span className="block truncate text-sm text-muted-foreground">
          {`Won ${won[first]} of ${plural(closed, "round", "rounds")}`}
        </span>
      </span>
      <span className="text-[44px] leading-none font-semibold tracking-tight text-success-ink tabular-nums">
        {final[first]}
        <span className="sr-only"> out of 100</span>
      </span>
    </div>
  )
}

/** The final scores, best first, each a bar out of 100. */
function Standings({ test, names }: { test: SpeedTest; names: string[] }) {
  const { final } = test.scores
  if (final.every((one) => one === null)) return null
  const first = winner(test)
  return (
    <ol className="flex flex-col gap-3 px-4 py-4">
      {standings(test).map((i) => (
        <li
          key={i}
          data-speed-standing
          className="grid grid-cols-[minmax(0,8rem)_1fr_2rem] items-center gap-3"
        >
          <span className="flex min-w-0 items-center gap-2">
            <ProviderMark
              slug={test.contestants[i].provider}
              name={names[i]}
              className="size-4 shrink-0"
            />
            <span className={cn("truncate text-sm", i === first && "font-semibold")}>
              {names[i]}
            </span>
          </span>
          <Bar share={(final[i] ?? 0) / 100} best={i === first} />
          <span className={cn("text-right text-sm tabular-nums", i === first && "font-semibold")}>
            {final[i] ?? "–"}
          </span>
        </li>
      ))}
    </ol>
  )
}

// --- round by round -----------------------------------------------------------------------------

/** One session in the grid: its score once the round is in, and until then what it is doing. */
function RoundCell({
  session,
  score,
  best,
}: {
  session: SpeedSession
  score: number | null
  best: boolean
}) {
  const base = "flex h-10 min-w-0 items-center justify-center rounded-xl text-sm tabular-nums"
  const { state } = session
  if (state === "queued")
    return (
      <span className={cn(base, "border border-dashed border-border")}>
        <span className="sr-only">Waiting</span>
      </span>
    )
  if (state === "running" || state === "checking")
    return (
      <span className={cn(base, "bg-success/15 text-success-ink")}>
        <Spinner aria-label={SESSION_WORDS[state]} />
      </span>
    )
  if (state === "stopped")
    return (
      <span className={cn(base, "bg-muted text-muted-foreground")}>
        <span aria-hidden>–</span>
        <span className="sr-only">Stopped</span>
      </span>
    )
  if (state !== "passed" || session.fell_back) {
    const why = session.fell_back ? "Fell back" : SESSION_WORDS[state]
    return (
      <span className={cn(base, "bg-destructive/10 text-destructive-ink")}>
        <XIcon className="size-4" aria-hidden />
        <span className="sr-only">{why}</span>
      </span>
    )
  }
  if (score === null)
    return (
      <span className={cn(base, "bg-muted text-muted-foreground")}>
        <CheckIcon className="size-4" aria-hidden />
        <span className="sr-only">Passed</span>
      </span>
    )
  return (
    <span
      data-round-best={best || undefined}
      className={cn(base, best ? "bg-success font-semibold text-primary-foreground" : "bg-muted")}
    >
      {score}
      {best && <span className="sr-only"> (best)</span>}
    </span>
  )
}

/** Every round as a column and every contestant as a row, which opens its sessions. */
function Rounds({
  test,
  names,
  onSessions,
}: {
  test: SpeedTest
  names: string[]
  onSessions: (contestant: number) => void
}) {
  const { rounds, won } = test.scores
  const grid = { gridTemplateColumns: `repeat(${test.runs}, minmax(0, 1fr))` }
  const gap = test.runs > 6 ? "gap-1" : "gap-1.5"
  return (
    <SettingsSection title="Rounds">
      <div className="flex flex-col py-2">
        <div
          aria-hidden
          className={cn("grid px-4 pt-1 text-center text-xs text-muted-foreground", gap)}
          style={grid}
        >
          {rounds.map((one) => (
            <span key={one.n} className="tabular-nums">
              {one.n}
            </span>
          ))}
        </div>
        {test.contestants.map((one, i) => (
          <button
            key={i}
            type="button"
            data-speed-lane
            onClick={() => onSessions(i)}
            className="flex w-full flex-col gap-1.5 px-4 py-2 text-left hover:bg-accent"
          >
            <span className="flex w-full items-center gap-2 text-[13px]">
              <ProviderMark slug={one.provider} name={names[i]} className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate font-medium">{names[i]}</span>
              {won[i] > 0 && (
                <span className="shrink-0 text-muted-foreground tabular-nums">Won {won[i]}</span>
              )}
            </span>
            <span className={cn("grid w-full", gap)} style={grid}>
              {(one.sessions ?? []).map((session, n) => (
                <RoundCell
                  key={session.n}
                  session={session}
                  score={rounds[n]?.scores[i] ?? null}
                  best={rounds[n]?.best.includes(i) ?? false}
                />
              ))}
            </span>
          </button>
        ))}
      </div>
    </SettingsSection>
  )
}

// --- figure by figure ---------------------------------------------------------------------------

/** One contestant in an opened figure: the band its sessions ran between and the middle one on it. */
function ValueRow({
  figure,
  index,
  slug,
  name,
  top,
}: {
  figure: Figure
  index: number
  slug: string
  name: string
  top: number
}) {
  const one = figure.values[index]
  const best = figure.leader === index
  const at = (n: number) => `${top ? (n / top) * 100 : 0}%`
  const spread = one?.min !== undefined && one.max !== undefined && one.max > one.min
  return (
    <li data-speed-value className="flex flex-col gap-1.5 py-2">
      <span className="flex items-baseline gap-2">
        <ProviderMark slug={slug} name={name} className="size-4 shrink-0 self-center" />
        <span className={cn("min-w-0 flex-1 truncate text-sm", best && "font-semibold")}>
          {name}
        </span>
        {one?.range && (
          <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {one.range}
          </span>
        )}
        <span
          className={cn(
            "min-w-14 text-right text-sm whitespace-nowrap tabular-nums",
            best && "font-semibold",
          )}
        >
          {one?.words ?? "–"}
          {best && <span className="sr-only"> (best)</span>}
        </span>
      </span>
      {one && spread ? (
        <span className="relative h-3" aria-hidden>
          <span className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-muted" />
          <span
            className={cn(
              "absolute top-1/2 h-2 -translate-y-1/2 rounded-full",
              best ? "bg-success/40" : "bg-muted-foreground/30",
            )}
            style={{ left: at(one.min!), right: `calc(100% - ${at(one.max!)})` }}
          />
          <span
            className={cn(
              "absolute top-1/2 size-3 -translate-1/2 rounded-full ring-2 ring-card",
              best ? "bg-success" : "bg-muted-foreground",
            )}
            style={{ left: at(one.value) }}
          />
        </span>
      ) : (
        one && <Bar share={top ? one.value / top : 0} best={best} />
      )}
    </li>
  )
}

/** A figure: who leads it and what the next one has. A press opens the whole comparison. */
function FigureRow({
  figure,
  test,
  names,
  open,
  onOpen,
}: {
  figure: Figure
  test: SpeedTest
  names: string[]
  open: boolean
  onOpen: () => void
}) {
  const [first, second] = figure.order
  const lead = figure.values[first]!
  const next = second === undefined ? undefined : figure.values[second]!
  const line =
    next === undefined
      ? undefined
      : figure.leader === undefined
        ? `Tied with ${names[second]}`
        : `${names[second]} ${next.words}`
  const several = test.contestants.length > 1
  const top = Math.max(...figure.values.map((one) => one?.max ?? one?.value ?? 0))
  const rest = test.contestants.flatMap((_, i) => (figure.order.includes(i) ? [] : [i]))
  const face = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base">{figure.title}</span>
        {line && (
          <span className="block truncate text-[13px] text-muted-foreground tabular-nums">
            {line}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {several && (
          <ProviderMark
            slug={test.contestants[first].provider}
            name={names[first]}
            className="size-4"
          />
        )}
        <span className="text-base font-semibold whitespace-nowrap tabular-nums">
          {several && <span className="sr-only">{names[first]} </span>}
          {lead.words}
        </span>
      </span>
    </>
  )
  if (!several)
    return (
      <div data-speed-figure={figure.id} className="flex min-h-[60px] items-center gap-3 px-4 py-2">
        {face}
      </div>
    )
  return (
    <div data-speed-figure={figure.id}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onOpen}
        className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent"
      >
        {face}
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div className="px-4 pb-3">
          <ol className="flex flex-col">
            {[...figure.order, ...rest].map((i) => (
              <ValueRow
                key={i}
                figure={figure}
                index={i}
                slug={test.contestants[i].provider}
                name={names[i]}
                top={top}
              />
            ))}
          </ol>
          <p className="pt-1 text-right text-xs text-muted-foreground">
            {figure.weight ? `${figure.weight}% of the score` : "Not scored"}
          </p>
        </div>
      )}
    </div>
  )
}

function Figures({ test, names }: { test: SpeedTest; names: string[] }) {
  const figures = figuresOf(test)
  const [open, setOpen] = useState<string | undefined>("job_s")
  if (!figures.length) return null
  return (
    <SettingsSection title="Figures">
      {figures.map((one) => (
        <FigureRow
          key={one.id}
          figure={one}
          test={test}
          names={names}
          open={open === one.id}
          onOpen={() => setOpen(open === one.id ? undefined : one.id)}
        />
      ))}
    </SettingsSection>
  )
}

/** A whole test: the verdict and what can be done next, the rounds, then the figures. */
export function SpeedResults({
  test,
  menu,
  onSessions,
  onNew,
  onStop,
  stopping,
  onRemove,
}: {
  test: SpeedTest
  menu: Menu
  onSessions: (contestant: number) => void
  onNew?: () => void
  onStop?: () => void
  stopping?: boolean
  onRemove?: () => void
}) {
  const names = contestantNames(test, menu)
  const running = test.state === "running"
  return (
    <div className="flex flex-col gap-6" data-speed-test={test.state}>
      <div className="flex flex-col gap-4">
        <SettingsSection
          title={testTitle(test)}
          aside={
            running || test.state === "finished"
              ? when(test)
              : `${stateWords(test)} · ${when(test)}`
          }
        >
          <Headline test={test} names={names} />
          {test.contestants.length > 1 && <Standings test={test} names={names} />}
        </SettingsSection>
        {(running ? onStop : onNew || onRemove) && (
          <div className="flex justify-center gap-2">
            {running ? (
              <Button
                variant="secondary"
                className="h-11 px-6"
                onClick={onStop}
                disabled={stopping}
              >
                {stopping && <Spinner />}
                Stop test
              </Button>
            ) : (
              <>
                {onNew && (
                  <Button className="h-11 px-6" onClick={onNew}>
                    <TimerIcon aria-hidden />
                    New test
                  </Button>
                )}
                {onRemove && (
                  <Button
                    variant="secondary"
                    className="size-11 p-0 text-destructive-ink"
                    aria-label="Delete test"
                    onClick={onRemove}
                  >
                    <Trash2Icon aria-hidden />
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      <Rounds test={test} names={names} onSessions={onSessions} />
      <Figures test={test} names={names} />
    </div>
  )
}

// --- a new test ---------------------------------------------------------------------------------

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (n: number) => void
}) {
  const button =
    "inline-flex size-11 items-center justify-center rounded-full hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent"
  return (
    <span className="flex items-center gap-1" role="group" aria-label={label}>
      <button
        type="button"
        aria-label="Fewer"
        className={button}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <MinusIcon className="size-4" aria-hidden />
      </button>
      <span className="w-6 text-center text-base tabular-nums" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        aria-label="More"
        className={button}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <PlusIcon className="size-4" aria-hidden />
      </button>
    </span>
  )
}

/**
 * The bot whose host runs the test: drawn where more than one bot could, in the form and beside a
 * refusal, so a host that can run a test is one tap away.
 */
export function SpeedBotRow({ bot, onBot }: { bot?: string; onBot?: () => void }) {
  if (!bot || !onBot) return null
  return <SettingsRow icon={BotIcon} title="Bot" value={bot} onClick={onBot} />
}

/** The form that starts a test: one model, the providers to race it on, and how to run them. */
export function SpeedForm({
  draft,
  menu,
  bot,
  onBot,
  onDraft,
  onModel,
  onAdd,
  onStart,
  starting,
  busy,
  error,
}: {
  draft: SpeedDraft
  menu: Menu
  /** The bot whose host runs the test, named where there is more than one to pick from. */
  bot?: string
  onBot?: () => void
  onDraft: (draft: SpeedDraft) => void
  /** Picks the model to race. */
  onModel: () => void
  /** Adds another model beside it. */
  onAdd: () => void
  onStart: () => void
  starting?: boolean
  /** A test is running already: one runs at a time. */
  busy?: boolean
  error?: string
}) {
  const offered = lineup(menu, draft)
  const full = draft.contestants.length >= MAX_CONTESTANTS
  const count = sessionCount(draft)
  const set = (change: Partial<SpeedDraft>) => onDraft({ ...draft, ...change })
  const isOn = (one: ModelChoice) => draft.contestants.some((has) => sameChoice(has, one))
  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title="New test">
        <SpeedBotRow bot={bot} onBot={onBot} />
        <SettingsRow
          icon={CpuIcon}
          title={draft.model ? "Model" : "Pick a model"}
          value={draft.model && modelKey(draft.model.model)}
          onClick={onModel}
        />
      </SettingsSection>
      {draft.model && (
        <>
          <SettingsSection
            title="Providers"
            aside={`${draft.contestants.length} of ${offered.length}`}
          >
            {offered.map((one) => {
              const name = providerName(menu, one.provider)
              const on = isOn(one)
              return (
                <SettingsRow
                  key={`${one.provider}\n${one.model}`}
                  icon={<ProviderMark slug={one.provider} name={name} className="size-4.5" />}
                  title={name}
                  sub={one.model}
                  checked={on}
                  switchLabel={`${name}, ${one.model}`}
                  disabled={!on && full}
                  onCheckedChange={(next) => onDraft(toggle(draft, one, next))}
                />
              )
            })}
            {!full && <SettingsRow icon={PlusIcon} title="Add another model" onClick={onAdd} />}
          </SettingsSection>
          <SettingsSection title="">
            <SettingsRow
              icon={RepeatIcon}
              title="Rounds"
              end={
                <Stepper
                  label="Rounds"
                  value={draft.runs}
                  min={1}
                  max={MAX_RUNS}
                  onChange={(runs) => set({ runs })}
                />
              }
            />
            <div className="px-4 py-3">
              <Segmented
                label="Order"
                options={MODES}
                value={draft.mode}
                onChange={(mode) => set({ mode })}
              />
            </div>
            <SettingsRow
              icon={LayersIcon}
              title="Concurrent requests"
              sub="Up to 32 at once"
              checked={draft.probe}
              onCheckedChange={(probe) => set({ probe })}
            />
          </SettingsSection>
        </>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-2 px-5 text-[13px] text-destructive-ink">
          <CircleAlertIcon className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {draft.model && (
        <Button
          className="h-12 w-full rounded-full text-base"
          disabled={!count || starting || busy}
          onClick={onStart}
        >
          {starting ? <Spinner /> : <TimerIcon aria-hidden />}
          {count ? `Start ${plural(count, "session", "sessions")}` : "Start test"}
        </Button>
      )}
    </div>
  )
}

// --- earlier tests ------------------------------------------------------------------------------

/** The earlier tests, newest first, each by its model and who won. */
function SpeedHistory({
  tests,
  menu,
  onOpen,
}: {
  tests: SpeedTest[]
  menu: Menu
  onOpen: (id: string) => void
}) {
  if (!tests.length) return null
  return (
    <SettingsSection title="Earlier">
      {tests.map((test) => {
        const names = contestantNames(test, menu)
        const first = winner(test)
        const shown = first ?? 0
        return (
          <button
            key={test.id}
            type="button"
            onClick={() => onOpen(test.id)}
            className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent"
          >
            <Mark slug={test.contestants[shown].provider} name={names[shown]} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base">{testTitle(test)}</span>
              <span className="block truncate text-[13px] text-muted-foreground">
                {`${first === undefined ? stateWords(test) : names[first]} · ${when(test)}`}
              </span>
            </span>
            {first !== undefined && (
              <span className="text-base font-semibold tabular-nums">
                {test.scores.final[first]}
              </span>
            )}
          </button>
        )
      })}
    </SettingsSection>
  )
}

// --- one contestant's sessions ------------------------------------------------------------------

const SESSION_MARK: Partial<Record<SpeedSession["state"], ReactNode>> = {
  passed: <CheckIcon className="size-4 text-success-ink" aria-hidden />,
  failed: <XIcon className="size-4 text-destructive-ink" aria-hidden />,
  error: <CircleAlertIcon className="size-4 text-destructive-ink" aria-hidden />,
  running: <Spinner />,
  checking: <Spinner />,
}

/** One contestant's sessions, round by round, each with its score, its figures or why it failed. */
export function SessionsSheet({
  test,
  at,
  menu,
  onClose,
}: {
  test: SpeedTest
  /** The contestant, by its place in the test. */
  at: number
  menu: Menu
  onClose: () => void
}) {
  const contestant = test.contestants[at]
  const name = providerName(menu, contestant.provider)
  const { served_as } = contestant.summary
  const { concurrency } = contestant
  return (
    <BottomSheet label={`${name} sessions`} onClose={onClose}>
      <div className="flex items-center gap-3 px-1 pb-2">
        <Mark slug={contestant.provider} name={name} large />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xl font-semibold">{name}</span>
          <span className="block truncate text-sm text-muted-foreground">{contestant.model}</span>
        </span>
      </div>
      {served_as.length > 0 && (
        <p className="px-1 text-[13px] break-words text-muted-foreground">
          Served as {served_as.join(", ")}
        </p>
      )}
      <div className="divide-y divide-border">
        {(contestant.sessions ?? []).map((one, n) => {
          const why = one.state === "failed" ? one.check?.split("\n")[0] : one.error
          const round = test.scores.rounds[n]
          const score = round?.scores[at] ?? null
          const best = round?.best.includes(at)
          // A figure keeps its words together, so a line only breaks between two of them.
          const line = sessionLine(one)
            .replace(/ (?!· )/g, "\u00a0")
            .replace(/·\u00a0/g, "· ")
          return (
            <div key={one.n} data-session={one.state} className="flex items-start gap-3 px-1 py-3">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-base">
                  Round {one.n}
                  <span className="inline-flex items-center gap-1 text-[13px] text-muted-foreground">
                    {SESSION_MARK[one.state]}
                    {one.fell_back ? "Fell back" : SESSION_WORDS[one.state]}
                  </span>
                </span>
                {line && (
                  <span className="block text-[13px] text-muted-foreground tabular-nums">
                    {line}
                  </span>
                )}
                {why && (
                  <span className="mt-0.5 block text-[13px] break-words text-destructive-ink">
                    {why}
                  </span>
                )}
              </span>
              {score !== null && (
                <span
                  className={cn(
                    "inline-flex h-8 min-w-11 shrink-0 items-center justify-center rounded-full px-2 text-sm tabular-nums",
                    best ? "bg-success font-semibold text-primary-foreground" : "bg-muted",
                  )}
                >
                  {score}
                  {best && <span className="sr-only"> (best)</span>}
                </span>
              )}
            </div>
          )
        })}
        {concurrency && (
          <div className="flex items-start gap-3 px-1 py-3">
            <span className="min-w-0 flex-1">
              <span className="block text-base">Concurrent requests</span>
              {concurrencyEnd(concurrency) && (
                <span className="block text-[13px] text-muted-foreground">
                  {concurrencyEnd(concurrency)!.replace(/^./, (c) => c.toUpperCase())}
                </span>
              )}
              {concurrency.error && (
                <span className="mt-0.5 block text-[13px] break-words text-destructive-ink">
                  {concurrency.error}
                </span>
              )}
            </span>
            <span className="text-base font-semibold tabular-nums">
              {concurrency.held ?? "–"}
              {concurrency.ended === "top" && "+"}
            </span>
          </div>
        )}
      </div>
    </BottomSheet>
  )
}

/** The page's whole drawing, for the screen and its stories alike. */
export function SpeedTestView({
  unsupported,
  bot,
  onBot,
  latest,
  earlier,
  menu,
  form,
  onSessions,
  onNew,
  onStop,
  stopping,
  onRemove,
  onOpen,
}: {
  /** Why this bot's host can't run a test, said in place of the page. */
  unsupported?: string
  /** The bot whose host runs the test, and its picker: the row stays beside the refusal, so a host
   *  that can run a test is one tap away. */
  bot?: string
  onBot?: () => void
  latest?: SpeedTest
  earlier: SpeedTest[]
  menu: Menu
  /** The form, drawn in the page until there is a test to show; then New test opens it. */
  form: ReactNode
  onSessions: (test: SpeedTest, contestant: number) => void
  onNew: () => void
  onStop: () => void
  stopping?: boolean
  onRemove?: () => void
  onOpen: (id: string) => void
}) {
  if (unsupported)
    return (
      <SettingsSection title="">
        <SpeedBotRow bot={bot} onBot={onBot} />
        <SettingsRow icon={TimerIcon} title="Speed test" sub={unsupported} />
      </SettingsSection>
    )
  if (!latest) return form
  return (
    <>
      <SpeedResults
        key={latest.id}
        test={latest}
        menu={menu}
        onSessions={(i) => onSessions(latest, i)}
        onNew={onNew}
        onStop={onStop}
        stopping={stopping}
        onRemove={onRemove}
      />
      <SpeedHistory tests={earlier} menu={menu} onOpen={onOpen} />
    </>
  )
}
