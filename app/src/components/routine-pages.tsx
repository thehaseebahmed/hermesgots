/**
 * The larger pieces of Routines, drawn the same on the board and with a real bot: one routine's page
 * and the form that makes or edits a routine. They take what to show already in words, so the
 * board's made-up routines and a host's own draw through the same code.
 */
import { LoaderCircleIcon, PlayIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { PRESETS, formProblem } from "@/lib/routine-plan"
import { cn } from "@/lib/utils"
import { MoreButton } from "./options-menu"
import {
  BackButton,
  HeadAction,
  INPUT,
  PageSheet,
  PillButton,
  SectionHead,
  SheetField,
} from "./page-frame"
import { useDevice } from "./responsive"
import { RoutineFact } from "./routine-parts"
import {
  FilterChips,
  GREEN_FILL,
  GREEN_SOFT,
  GREEN_TEXT,
  RunHistory,
  WorkSpinner,
} from "./work-marks"

export type Standing = "ok" | "fail" | "running" | "paused"

/** A run in a routine's list: its day and time already in words. */
export interface PageRun {
  day: string
  clock: string
  ok: boolean
  /** How long it took, "26s"; empty where the host didn't say. */
  dur: string
}

/** Where its answer goes: the reader's inbox, nowhere, or a target named as the host stores it. */
export type Landing = { to: "chats" } | { to: "none" } | { to: "other"; name: string }

export function RoutinePage({
  name,
  backLabel,
  sub,
  face,
  bot,
  standing,
  why,
  error,
  last,
  runs,
  next,
  skip,
  prompt,
  when,
  landing,
  skills,
  onBack,
  onRunNow,
  onMenu,
  onEdit,
  onOpenRun,
  onAskFix,
  onResume,
}: {
  name: string
  /** The page Back names, or Routines when none does. */
  backLabel?: string
  /** Its schedule in words, with its bot's name first on a super agent's board. */
  sub: string
  face: ReactNode
  /** The bot that runs it, by name. */
  bot: string
  standing: Standing
  /** What went wrong, in a few words, for a failing routine. */
  why: string
  error?: string
  /** The last time it ran: when, whether it worked, and what to show of it. */
  last: { line: string; ok: boolean | null; body: ReactNode; onOpen?: () => void }
  /** Its finished runs, oldest first; the list shows the newest six, and a pick names one by its place here. */
  runs: PageRun[]
  /** When it runs next; none where the host gives no next run. */
  next?: { clock: string; day: string; soon: string }
  /** Skipping the next run, where it can be; the button stays hidden otherwise. */
  skip?: { skipped: number; onSkip: () => void; onUnskip: () => void }
  prompt: string
  when: string
  landing: Landing
  skills: string[]
  onBack: () => void
  onRunNow: () => void
  onMenu: (button: HTMLElement) => void
  /** Hidden where the host can't edit a routine. */
  onEdit?: () => void
  onOpenRun: (i: number) => void
  onAskFix: () => void
  onResume: () => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const running = standing === "running"
  const paused = standing === "paused"
  const failing = standing === "fail"
  const days: { label: string; rows: { i: number; run: PageRun }[] }[] = []
  runs
    .map((run, i) => ({ i, run }))
    .slice(-6)
    .reverse()
    .forEach((row) => {
      let g = days.find((d) => d.label === row.run.day)
      if (!g) {
        g = { label: row.run.day, rows: [] }
        days.push(g)
      }
      g.rows.push(row)
    })

  return (
    <div className="flex flex-col">
      <header
        className={cn("flex items-center gap-3", phone ? "px-3 py-2" : "px-7 pt-5 pb-2")}
      >
        <BackButton to={backLabel ?? "Routines"} onClick={onBack} />
        {face}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-semibold">{name}</span>
          <span className="block truncate text-sm text-muted-foreground">{sub}</span>
        </span>
        <HeadAction
          icon={running ? LoaderCircleIcon : PlayIcon}
          spin={running}
          dark={!running}
          className={running ? cn(GREEN_SOFT, GREEN_TEXT) : undefined}
          label={running ? "Running now" : `Run ${name} now`}
          onClick={onRunNow}
        >
          {running ? "Running" : "Run now"}
        </HeadAction>
        <MoreButton label="Routine options" onOpen={onMenu} />
      </header>
      <div
        className={cn(
          "grid gap-5",
          phone ? "grid-cols-1 p-4" : "px-7 py-5",
          device === "tablet"
            ? "grid-cols-[1fr_300px]"
            : device === "desktop"
              ? "grid-cols-[1fr_360px]"
              : "",
        )}
      >
        <div className="flex min-w-0 flex-col gap-5">
          {failing && (
            <section className="flex flex-col gap-3 rounded-3xl bg-destructive/6 p-4 ring-[1.5px] ring-destructive/35">
              <span className="font-semibold text-destructive-ink">{why}</span>
              {error && (
                <>
                  <span className="text-sm text-muted-foreground">Last error from the host</span>
                  <p className="rounded-2xl bg-background px-3 py-2.5 font-mono text-[13px] break-words text-destructive-ink">
                    {error}
                  </p>
                </>
              )}
              <span className="flex flex-wrap gap-2">
                <PillButton size={38} dark onClick={onAskFix}>
                  Ask {bot} to fix it
                </PillButton>
                <PillButton size={38} onClick={onRunNow}>
                  Run again
                </PillButton>
              </span>
            </section>
          )}
          {running && (
            <p className={cn("flex items-center gap-2 text-sm font-medium", GREEN_TEXT)}>
              <WorkSpinner />
              {landing.to === "chats"
                ? "Its answer lands in your inbox when it’s done"
                : "Running now"}
            </p>
          )}
          <section
            aria-label="Last time"
            className="flex flex-col gap-2.5 rounded-3xl bg-card p-5 ring-1 ring-border"
          >
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                aria-hidden
                className={cn(
                  "size-2 rounded-full",
                  last.ok === null
                    ? "bg-muted-foreground/30"
                    : last.ok
                      ? GREEN_FILL
                      : "bg-destructive",
                )}
              />
              {last.line}
            </span>
            <div className={cn("leading-relaxed", phone ? "text-[17px]" : "text-[19px]")}>
              {last.body}
            </div>
            {last.onOpen && (
              <PillButton className="self-start" onClick={last.onOpen}>
                Open this run
              </PillButton>
            )}
          </section>
          {runs.length > 0 && (
            <section aria-label="Runs" className="flex flex-col gap-3">
              <SectionHead name="Runs" dot="bg-foreground/60" />
              <RunHistory
                runs={runs.map((run) => (run.ok ? "ok" : "fail"))}
                height={24}
                onPick={onOpenRun}
              />
              {days.map((d) => (
                <div key={d.label} className="flex flex-col gap-0.5">
                  <span className="px-3 text-xs font-semibold text-muted-foreground">
                    {d.label}
                  </span>
                  {d.rows.map(({ i, run }) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onOpenRun(i)}
                      className="flex h-11 items-center gap-3 rounded-xl px-3 text-left text-sm hover:bg-accent"
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "size-2 rounded-full",
                          run.ok ? GREEN_FILL : "bg-destructive",
                        )}
                      />
                      <span className="w-16 font-medium tabular-nums">{run.clock}</span>
                      <span className={cn("flex-1", !run.ok && "text-destructive-ink")}>
                        {run.ok ? "Succeeded" : "Failed"}
                      </span>
                      <span className="text-muted-foreground tabular-nums">{run.dur}</span>
                    </button>
                  ))}
                </div>
              ))}
            </section>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <section
            aria-label="Next run"
            className={cn(
              "flex flex-col gap-1.5 rounded-3xl p-5",
              paused || !next ? "bg-muted" : "bg-primary/6 dark:bg-success/8",
            )}
          >
            <span
              className={cn(
                "text-sm font-semibold",
                paused || !next ? "text-muted-foreground" : GREEN_TEXT,
              )}
            >
              {paused
                ? "Paused"
                : !next
                  ? "No next run"
                  : skip && skip.skipped > 1
                    ? "Next run, after the ones you skipped"
                    : skip?.skipped
                      ? "Next run, after the one you skipped"
                      : "Next run"}
            </span>
            {!paused && next && (
              <span className="text-[44px] leading-none font-semibold tabular-nums">
                {next.clock}
              </span>
            )}
            <span className="text-sm text-muted-foreground">
              {paused
                ? "It won’t run until you resume it"
                : next
                  ? `${next.day} · ${next.soon}`
                  : "Its host has nothing planned for it"}
            </span>
            {(paused || skip) && (
              <span className="mt-2">
                {paused ? (
                  <PillButton dark size={38} onClick={onResume}>
                    Resume
                  </PillButton>
                ) : skip && skip.skipped > 0 ? (
                  <PillButton
                    size={38}
                    className="bg-background"
                    sound="undo"
                    onClick={skip.onUnskip}
                  >
                    Undo the skip
                  </PillButton>
                ) : (
                  skip && (
                    <PillButton size={38} className="bg-background" onClick={skip.onSkip}>
                      Skip the next run
                    </PillButton>
                  )
                )}
              </span>
            )}
          </section>
          <section aria-label="What it does" className="flex flex-col gap-2">
            <span className="flex min-h-9 items-center justify-between">
              <h2 className="text-[15px] font-semibold">What it does</h2>
              {onEdit && <PillButton onClick={onEdit}>Edit</PillButton>}
            </span>
            <p className="rounded-2xl bg-muted px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">
              {prompt}
            </p>
            <div className="flex flex-col divide-y divide-border">
              <RoutineFact name="When" value={when} note={`By ${bot}’s host clock`} />
              <RoutineFact
                name="Where the answer lands"
                value={
                  landing.to === "none"
                    ? "Nowhere"
                    : landing.to === "other"
                      ? landing.name
                      : "Inbox"
                }
                note={
                  landing.to === "none"
                    ? "The answer stays in its run history"
                    : landing.to === "other"
                      ? "Set on the host"
                      : "Each run’s answer waits in the sidebar until you read it"
                }
              />
              <RoutineFact
                name="Skills it may use"
                value={skills.length ? `${skills.length} of ${bot}’s skills` : "None"}
              />
            </div>
            {skills.length > 0 && (
              <span className="flex flex-wrap gap-1.5">
                {skills.map((s) => (
                  <span key={s} className="rounded-full bg-muted px-2.5 py-1 font-mono text-xs">
                    {s}
                  </span>
                ))}
              </span>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

export type FormPreset = "minutes" | "hours" | "daily" | "weekdays" | "once" | "custom"

export interface FormValues {
  name: string
  prompt: string
  preset: FormPreset
  /** A count, an `HH:MM` time or an expression, as the preset asks. */
  at: string
  deliver: "chats" | "none" | "keep"
  skills: string[]
}

/** The routine form: name, what it does, when, where the answer lands and its skills. */
export function FormSheet({
  editing,
  bot,
  made,
  initial,
  skills,
  keepName,
  field,
  start,
  words,
  saving,
  onClose,
  onSave,
}: {
  editing: boolean
  bot: string
  /** The bot a super agent's new routine is made on. */
  made?: string
  /** What the form opens with; its words then stay in the form until you save. */
  initial: FormValues
  /** The skills it may pick from. */
  skills: string[]
  /** The target it delivers to now, where the form can't name it. */
  keepName?: string
  /** The field each preset fills in, and what it starts at. */
  field: Record<FormPreset, string>
  start: Record<FormPreset, string>
  /** What the form's When says in words; empty where it can't be read. */
  words: (f: FormValues) => string
  saving?: boolean
  onClose: () => void
  onSave: (f: FormValues) => void
}) {
  const [f, setF] = useState(initial)
  const set = (more: Partial<FormValues>) => setF({ ...f, ...more })
  const can = Boolean(f.name.trim() && f.prompt.trim()) && !saving
  const problem = formProblem(f, !editing)
  const said = words(f)
  const choices = [
    ...(f.deliver === "keep" || initial.deliver === "keep"
      ? [["keep", keepName ?? "As it is now", "Where it delivers now"] as const]
      : []),
    ["chats", "Inbox", "Each run’s answer waits in the sidebar until you read it"] as const,
    ["none", "Nowhere", "The answer stays in its run history"] as const,
  ]
  const offered = [...new Set([...skills, ...f.skills])]
  return (
    <PageSheet
      title={editing ? "Edit routine" : "New routine"}
      sub={made ? `Made on ${made}` : undefined}
      onClose={onClose}
    >
      <SheetField label="Name">
        <input
          className={INPUT}
          value={f.name}
          maxLength={200}
          onChange={(e) => set({ name: e.target.value })}
        />
      </SheetField>
      <label className="flex flex-col gap-1.5">
        <span className="flex justify-between text-sm font-medium">
          What it does
          <span className="font-normal text-muted-foreground tabular-nums">
            {f.prompt.length} / 5000
          </span>
        </span>
        <div className="overflow-hidden rounded-2xl bg-muted ring-1 ring-transparent focus-within:ring-ring">
          <textarea
            rows={8}
            maxLength={5000}
            value={f.prompt}
            onChange={(e) => set({ prompt: e.target.value })}
            className="block w-full resize-none bg-transparent px-4 py-3 text-base outline-none"
          />
        </div>
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">When</span>
        <FilterChips
          label="When"
          value={f.preset}
          onChange={(p) => set({ preset: p, at: start[p] })}
          items={(Object.keys(PRESETS) as FormPreset[]).map((k) => ({ key: k, name: PRESETS[k] }))}
          className="flex-wrap"
        />
        <SheetField label={field[f.preset]}>
          <input
            className={cn(INPUT, f.preset === "custom" && "font-mono")}
            value={f.at}
            inputMode={
              f.preset === "minutes" || f.preset === "hours" || f.preset === "once"
                ? "numeric"
                : "text"
            }
            onChange={(e) => set({ at: e.target.value })}
          />
        </SheetField>
        <span className={cn("text-sm", can && problem ? "text-warning-ink" : "text-muted-foreground")}>
          {(can && problem) || (said ? `${said}, by ${bot}’s host clock` : "Check this time")}
        </span>
      </div>
      <div role="radiogroup" aria-label="Where the answer lands" className="flex flex-col gap-2">
        <span className="text-sm font-medium">Where the answer lands</span>
        {choices.map(([k, t, sub]) => {
          const on = f.deliver === k
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => set({ deliver: k })}
              className={cn(
                "flex items-start gap-3 rounded-2xl p-3 text-left",
                on ? "bg-muted ring-[1.5px] ring-foreground" : "ring-1 ring-border",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 size-[18px] shrink-0 rounded-full ring-foreground",
                  on ? "ring-[5px]" : "ring-[1.5px] ring-muted-foreground",
                )}
              />
              <span>
                <span className="block text-sm font-semibold">{t}</span>
                <span className="block text-sm text-muted-foreground">{sub}</span>
              </span>
            </button>
          )
        })}
      </div>
      {offered.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Skills it may use</span>
          <span className="flex flex-wrap gap-2">
            {offered.map((s) => {
              const on = f.skills.includes(s)
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  data-sound="check"
                  onClick={() =>
                    set({ skills: on ? f.skills.filter((x) => x !== s) : [...f.skills, s] })
                  }
                  className={cn(
                    "h-9 rounded-full px-3 font-mono text-xs",
                    on ? cn(GREEN_SOFT, GREEN_TEXT) : "bg-muted text-foreground/75",
                  )}
                >
                  {s}
                </button>
              )
            })}
          </span>
        </div>
      )}
      <PillButton wide dark disabled={!can || Boolean(problem)} onClick={() => onSave(f)}>
        {editing ? "Save" : "Make the routine"}
      </PillButton>
    </PageSheet>
  )
}
