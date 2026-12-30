/**
 * Settings › Developer › Dictation test, as drawn. A test answers in this order: who won and whether
 * the lead means anything, each model against the words as they were heard, what each was good at,
 * then the samples, the ones most models missed first. While it runs the same cards fill in.
 * Everything comes from the props; `dictation-test-settings.tsx` reads the device.
 */
import {
  AudioLinesIcon,
  CheckIcon,
  CircleAlertIcon,
  DownloadIcon,
  EarIcon,
  FlaskConicalIcon,
  SparklesIcon,
  SquareIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { Segmented } from "@/components/segmented"
import { BottomSheet } from "@/components/sheets"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import {
  AS_HEARD,
  cleanScores,
  hardestFirst,
  hearScores,
  markReply,
  needsFix,
  outcome,
  percentWords,
  pickedModels,
  secondsWords,
  stepsLeft,
  stepsOf,
  toldApart,
  type CleanScore,
  type DictationTest,
  type EntrantId,
  type HearerId,
  type SampleSet,
  type TestDraft,
  type TestReply,
  type TestSample,
} from "@/lib/dictation-test"
import type { TestModelId } from "@/lib/dictation-test-bridge"
import { momentWords } from "@/lib/format"
import {
  localModel,
  smartEngine,
  SMART_ENGINES,
  speechModelsFor,
  statusOf,
  type LocalModelsState,
  type LocalModelStatus,
  type SmartEngineId,
} from "@/lib/local-model"
import { plural } from "@/lib/tools"
import { cn } from "@/lib/utils"

const MOMENT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
}
const when = (test: DictationTest) => momentWords(test.createdAt, undefined, MOMENT)

/** An entrant's name; `short` where several share a line. */
function nameOf(id: EntrantId, short = false) {
  if (id === AS_HEARD) return "As heard"
  const { title } = smartEngine(id)
  return short ? title.split(" ")[0] : title
}

const hearerName = (id: HearerId) => localModel(id)?.title ?? id

/** A bar to scale: green for the one that leads. */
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

/** What a finished test says under the winner's name. */
function verdictLine(test: DictationTest, scores: CleanScore[]): string {
  const [first, second] = scores
  if (first.id === AS_HEARD) return "No model did better"
  if (!second) return ""
  const other = second.id === AS_HEARD ? "no cleanup" : nameOf(second.id, true)
  if (!toldApart(test, first.id, second.id)) return `Too close to call with ${other}`
  return `${first.right - second.right} more right than ${other}`
}

/** The top of the card: the winner and how many it got right, or how far a running test has come. */
function Headline({ test, scores }: { test: DictationTest; scores: CleanScore[] }) {
  const heard = test.cleaners.length ? undefined : hearScores(test)[0]
  if (test.state === "running") {
    const total = stepsOf(test).length
    const left = stepsLeft(test)
    const next = left[0]
    const name = !next
      ? undefined
      : next.kind === "hear"
        ? hearerName(next.model)
        : nameOf(next.model)
    return (
      <div className="flex items-center gap-3 p-4" aria-live="polite">
        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-success/15 text-success-ink">
          <Spinner className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xl font-semibold">{name ?? "Finishing"}</span>
          <span className="block truncate text-sm text-muted-foreground tabular-nums">
            {total - left.length} of {total} runs done
          </span>
        </span>
      </div>
    )
  }
  // With no cleanup model in the test, the transcription models are what it compared.
  if (heard)
    return (
      <div className="flex items-center gap-3 p-4" data-dictation-winner={heard.id}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xl font-semibold">{hearerName(heard.id)}</span>
          <span className="block text-sm text-muted-foreground">Words right</span>
        </span>
        <span className="text-[44px] leading-none font-semibold tracking-tight text-success-ink tabular-nums">
          {heard.accuracy === undefined ? "–" : percentWords(heard.accuracy)}
        </span>
      </div>
    )
  const first = scores[0]
  // Only the words as heard scored, so no model ran.
  if (!first || scores.length === 1)
    return (
      <div className="p-4">
        <span className="block text-xl font-semibold">
          {test.state === "stopped" ? "Stopped early" : "No model ran"}
        </span>
      </div>
    )
  return (
    <div className="flex items-center gap-3 p-4" data-dictation-winner={first.id}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xl font-semibold">{nameOf(first.id)}</span>
        <span className="block text-sm text-muted-foreground">{verdictLine(test, scores)}</span>
      </span>
      <span className="text-[44px] leading-none font-semibold tracking-tight text-success-ink tabular-nums">
        {first.right}
        <span className="text-lg font-medium tracking-normal text-muted-foreground">
          <span aria-hidden>/{first.done}</span>
          <span className="sr-only"> of {first.done} right</span>
        </span>
      </span>
    </div>
  )
}

/** How many each got right, best first, the words as heard among them. */
function Standings({ test, scores }: { test: DictationTest; scores: CleanScore[] }) {
  if (scores.length < 2 || !test.cleaners.length) return null
  const lead = test.state === "running" ? undefined : scores[0].id
  return (
    <ol className="flex flex-col gap-3 px-4 py-4">
      {scores.map((one) => (
        <li
          key={one.id}
          data-dictation-standing={one.id}
          className="grid grid-cols-[6rem_1fr_3.25rem] items-center gap-3"
        >
          <span
            className={cn(
              "truncate text-sm",
              one.id === lead && "font-semibold",
              one.id === AS_HEARD && "text-muted-foreground",
            )}
          >
            {nameOf(one.id, true)}
          </span>
          <Bar share={one.right / test.samples.length} best={one.id === lead} />
          <span className="text-right text-sm tabular-nums">
            <span className={cn(one.id === lead && "font-semibold")}>{one.right}</span>
            <span className="text-muted-foreground">/{one.done}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

// --- what each was good at ----------------------------------------------------------------------

/** The models as rows and what they did as columns, each column's best in green. */
function Figures({ test, scores }: { test: DictationTest; scores: CleanScore[] }) {
  const models = scores.filter((one) => one.id !== AS_HEARD)
  if (!models.length) return null
  const toFix = test.samples.filter(needsFix).length
  const columns = [
    {
      title: "Fixed",
      sub: `of ${toFix}`,
      of: (one: CleanScore) => one.fixed,
      words: String,
    },
    {
      title: "Left alone",
      sub: `of ${test.samples.length - toFix}`,
      of: (one: CleanScore) => one.kept,
      words: String,
    },
    {
      title: "Words right",
      of: (one: CleanScore) => one.accuracy,
      words: percentWords,
    },
    {
      title: "Time",
      sub: "per sample",
      of: (one: CleanScore) => one.ms,
      words: secondsWords,
      least: true,
    },
  ]
  const several = models.length > 1 && test.state !== "running"
  const bests = columns.map((column) => {
    const shown = models.flatMap((one) => {
      const value = column.of(one)
      return value === undefined ? [] : [column.words(value)]
    })
    const values = models.flatMap((one) => column.of(one) ?? [])
    const best = column.least ? Math.min(...values) : Math.max(...values)
    // Every model level is no one's lead.
    return several && new Set(shown).size > 1 ? column.words(best) : undefined
  })
  return (
    <SettingsSection title="Figures">
      <table className="w-full table-fixed text-sm tabular-nums">
        <thead>
          <tr className="align-top text-xs text-muted-foreground">
            <th scope="col" className="w-[31%] py-2.5 pl-4 text-left font-medium">
              <span className="sr-only">Model</span>
            </th>
            {columns.map((column) => (
              <th key={column.title} scope="col" className="px-1 py-2.5 font-medium last:pr-3">
                {column.title}
                {column.sub && <span className="block font-normal">{column.sub}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {models.map((one) => (
            <tr key={one.id} className="border-t border-border">
              <th scope="row" className="h-12 truncate pl-4 text-left font-medium">
                {nameOf(one.id, true)}
              </th>
              {columns.map((column, c) => {
                const value = column.of(one)
                const shown = value === undefined ? "–" : column.words(value)
                const best = bests[c] !== undefined && shown === bests[c]
                return (
                  <td
                    key={column.title}
                    data-best={best || undefined}
                    className={cn(
                      "px-1 text-center last:pr-3",
                      best && "font-semibold text-success-ink",
                    )}
                  >
                    {shown}
                    {best && <span className="sr-only"> (best)</span>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </SettingsSection>
  )
}

/** The transcription models, by how many of the words said they heard. */
function Hearing({ test }: { test: DictationTest }) {
  const scores = hearScores(test)
  if (!scores.length) return null
  const total = test.samples.filter((one) => one.said).length
  return (
    <SettingsSection
      title={test.cleaners.length ? "Transcription" : "Figures"}
      aside={plural(total, "recording", "recordings")}
    >
      <ol className="flex flex-col gap-4 px-4 py-4">
        {scores.map((one, i) => {
          const best = i === 0 && scores.length > 1 && test.state !== "running"
          return (
            <li key={one.id} className="flex flex-col gap-1.5">
              <span className="flex items-baseline gap-2 text-sm tabular-nums">
                <span className={cn("min-w-0 flex-1 truncate", best && "font-semibold")}>
                  {hearerName(one.id)}
                </span>
                {one.ms !== undefined && (
                  <span className="text-xs text-muted-foreground">{secondsWords(one.ms)}</span>
                )}
                <span className={cn("min-w-10 text-right", best && "font-semibold")}>
                  {one.accuracy === undefined ? "–" : percentWords(one.accuracy)}
                </span>
              </span>
              <Bar share={one.accuracy ?? 0} best={best} />
            </li>
          )
        })}
      </ol>
    </SettingsSection>
  )
}

// --- sample by sample ---------------------------------------------------------------------------

function Verdict({ right }: { right: boolean }) {
  return right ? (
    <CheckIcon className="size-3.5 shrink-0 text-success-ink" aria-label="Right" />
  ) : (
    <XIcon className="size-3.5 shrink-0 text-destructive-ink" aria-label="Wrong" />
  )
}

const FIRST_SAMPLES = 8

function Samples({
  test,
  onSample,
}: {
  test: DictationTest
  onSample: (sample: TestSample) => void
}) {
  const [all, setAll] = useState(false)
  const samples = test.state === "running" ? test.samples : hardestFirst(test)
  const shown = all ? samples : samples.slice(0, FIRST_SAMPLES)
  return (
    <SettingsSection title="Samples" aside={String(samples.length)}>
      {shown.map((sample) => (
        <button
          key={sample.id}
          type="button"
          data-dictation-sample
          onClick={() => onSample(sample)}
          className="flex min-h-[60px] w-full flex-col justify-center gap-1 px-4 py-2.5 text-left hover:bg-accent"
        >
          <span className="w-full truncate text-[15px]">{sample.heard}</span>
          <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
            {test.cleaners.map((id) => {
              const right = outcome(test, id, sample)
              return (
                right !== undefined && (
                  <span key={id} className="inline-flex items-center gap-1">
                    <Verdict right={right} />
                    {nameOf(id, true)}
                  </span>
                )
              )
            })}
          </span>
        </button>
      ))}
      {samples.length > FIRST_SAMPLES && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="flex min-h-12 w-full items-center justify-center text-sm font-medium hover:bg-accent"
        >
          {all ? "Show less" : "Show more"}
        </button>
      )}
    </SettingsSection>
  )
}

function Reply({
  name,
  reply,
  answer,
  right,
}: {
  name: string
  reply: TestReply
  answer: string
  /** Unset where a reply is only read, as a transcription's is. */
  right?: boolean
}) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3">
      <span className="flex items-center gap-1.5 text-[13px] font-medium">
        {right !== undefined && <Verdict right={right} />}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {!reply.error && (
          <span className="font-normal text-muted-foreground tabular-nums">
            {secondsWords(reply.ms)}
          </span>
        )}
      </span>
      {reply.error ? (
        <p className="text-sm text-destructive-ink">{reply.error}</p>
      ) : (
        <p className="text-[15px] leading-relaxed break-words">
          {right
            ? reply.text
            : markReply(reply.text, answer).map((run, i) => (
                <span key={i}>
                  {i > 0 && " "}
                  {run.kind === "same" ? (
                    run.text
                  ) : run.kind === "extra" ? (
                    <ins className="rounded bg-destructive/10 px-0.5 text-destructive-ink no-underline">
                      {run.text}
                    </ins>
                  ) : (
                    <del className="text-muted-foreground">{run.text}</del>
                  )}
                </span>
              ))}
        </p>
      )}
    </div>
  )
}

/** One sample: what was heard, what should be typed and what each model made of it. */
export function SampleSheet({
  test,
  sample,
  sets,
  onClose,
}: {
  test: DictationTest
  sample: TestSample
  sets: Record<string, SampleSet>
  onClose: () => void
}) {
  const set = sample.set ? sets[sample.set] : undefined
  const group = "divide-y divide-border overflow-hidden rounded-[20px] ring-1 ring-border"
  return (
    <BottomSheet label="Sample" onClose={onClose}>
      <p className="px-1 pb-1 text-lg font-semibold">Sample</p>
      <div className="flex flex-col gap-4">
        <div className={group}>
          <Said title="Heard">{sample.heard}</Said>
          <Said title="Should be typed">{sample.wanted}</Said>
        </div>
        {test.cleaners.length > 0 && (
          <div className={group}>
            {test.cleaners.map((id) => {
              const reply = test.cleaned[id]?.[sample.id]
              return (
                reply && (
                  <Reply
                    key={id}
                    name={nameOf(id)}
                    reply={reply}
                    answer={sample.wanted}
                    right={outcome(test, id, sample)}
                  />
                )
              )
            })}
          </div>
        )}
        {sample.said && test.hearers.some((id) => test.heard[id]?.[sample.id]) && (
          <div className={group}>
            <Said title="Said">{sample.said}</Said>
            {test.hearers.map((id) => {
              const reply = test.heard[id]?.[sample.id]
              return (
                reply && (
                  <Reply key={id} name={hearerName(id)} reply={reply} answer={sample.said ?? ""} />
                )
              )
            })}
          </div>
        )}
        {set && (
          <p className="px-1 text-xs text-muted-foreground">
            <a href={set.url} target="_blank" rel="noreferrer" className="underline">
              {set.title}
            </a>
            {`, ${set.licence}`}
          </p>
        )}
      </div>
    </BottomSheet>
  )
}

function Said({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3">
      <span className="text-[13px] font-medium text-muted-foreground">{title}</span>
      <p className="text-[15px] leading-relaxed break-words whitespace-pre-line">{children}</p>
    </div>
  )
}

// --- a whole test -------------------------------------------------------------------------------

export function DictationResults({
  test,
  onSample,
  onNew,
  onStop,
  onRemove,
}: {
  test: DictationTest
  onSample: (sample: TestSample) => void
  onNew?: () => void
  onStop?: () => void
  onRemove?: () => void
}) {
  const scores = cleanScores(test)
  const running = test.state === "running"
  const broken = Object.entries(test.broken)
  return (
    <div className="flex flex-col gap-6" data-dictation-test={test.state}>
      <div className="flex flex-col gap-4">
        <SettingsSection
          title={test.cleaners.length ? "Smart cleanup" : "Transcription"}
          aside={test.state === "stopped" ? `Stopped · ${when(test)}` : when(test)}
        >
          <Headline test={test} scores={scores} />
          <Standings test={test} scores={scores} />
          {broken.length > 0 && (
            <ul className="flex flex-col gap-1.5 px-4 py-3 text-[13px] text-destructive-ink">
              {broken.map(([id, why]) => (
                <li key={id} className="flex gap-2">
                  <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 break-words">
                    {localModel(id)?.title ?? nameOf(id as SmartEngineId)}: {why}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SettingsSection>
        {(running ? onStop : onNew || onRemove) && (
          <div className="flex justify-center gap-2">
            {running ? (
              <Button variant="secondary" className="h-11 px-6" onClick={onStop}>
                Stop test
              </Button>
            ) : (
              <>
                {onNew && (
                  <Button className="h-11 px-6" onClick={onNew}>
                    <FlaskConicalIcon aria-hidden />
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
      <Figures test={test} scores={scores} />
      <Hearing test={test} />
      <Samples test={test} onSample={onSample} />
    </div>
  )
}

// --- a new test ---------------------------------------------------------------------------------

const SOURCES = [
  { value: "built-in", label: "Built-in" },
  { value: "own", label: "Mine" },
  { value: "both", label: "Both" },
] as const

/** One model of the form: a switch once it is on the device, and its download until then. */
function ModelRow({
  title,
  sub,
  icon,
  status,
  on,
  held,
  busy,
  onToggle,
  onDownload,
  onRemove,
}: {
  title: string
  sub: string
  icon: typeof SparklesIcon
  status?: Omit<LocalModelStatus, "id">
  on: boolean
  /** The device dictates with it, or keeps it itself, so it isn't deleted from here. */
  held: boolean
  /** Another model is downloading, or a test is running. */
  busy: boolean
  onToggle: (on: boolean) => void
  onDownload: () => void
  onRemove: () => void
}) {
  const round = "inline-flex size-11 shrink-0 items-center justify-center rounded-full"
  const end =
    status?.phase === "ready" ? (
      <>
        {!held && (
          <button
            type="button"
            aria-label={`Delete ${title}`}
            disabled={busy}
            onClick={onRemove}
            className={cn(round, "text-muted-foreground hover:bg-accent disabled:opacity-50")}
          >
            <Trash2Icon aria-hidden className="size-4" />
          </button>
        )}
        <Switch
          checked={on}
          onCheckedChange={onToggle}
          aria-label={title}
          className="data-checked:bg-(--hub)"
        />
      </>
    ) : status?.phase === "downloading" ? (
      <>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {status.progress ?? 0}%
        </span>
        <button
          type="button"
          aria-label={`Stop downloading ${title}`}
          onClick={onRemove}
          className={cn(round, "bg-muted")}
        >
          <SquareIcon aria-hidden className="size-3.5 fill-current" />
        </button>
      </>
    ) : (
      <button
        type="button"
        aria-label={`Download ${title}`}
        disabled={busy}
        onClick={onDownload}
        className={cn(round, "bg-muted disabled:opacity-50")}
      >
        <DownloadIcon aria-hidden className="size-4" />
      </button>
    )
  return (
    <SettingsRow
      icon={icon}
      title={title}
      sub={status?.phase === "error" ? (status.error ?? "The download failed.") : sub}
      end={end}
    />
  )
}

/** The form that starts a test: the samples it takes and the models it compares. */
export function DictationForm({
  draft,
  state,
  builtIn,
  own,
  recordings,
  busy,
  error,
  onDraft,
  onSamples,
  onDownload,
  onRemove,
  onStart,
}: {
  draft: TestDraft
  state?: LocalModelsState
  /** How many built-in samples there are, how many of the reader's own, and how many of those have sound. */
  builtIn: number
  own: number
  recordings: number
  /** A test is running already: one runs at a time. */
  busy?: boolean
  error?: string
  onDraft: (draft: TestDraft) => void
  onSamples: () => void
  onDownload: (model: TestModelId) => void
  onRemove: (model: TestModelId) => void
  onStart: () => void
}) {
  const source = own ? draft.source : "built-in"
  const samples = (source === "own" ? 0 : builtIn) + (source === "built-in" ? 0 : own)
  const heard = source === "built-in" ? 0 : recordings
  const engine = (id: SmartEngineId) => state?.engines?.find((one) => one.id === id)
  const picked = pickedModels(draft, state)
  const testing = picked.cleaners.length + (heard ? picked.hearers.length : 0)
  const downloading = [...(state?.engines ?? []), ...(state?.models ?? [])].some(
    (one) => one.phase === "downloading",
  )
  const toggle = (id: string) => (on: boolean) =>
    onDraft({
      ...draft,
      off: on ? draft.off.filter((one) => one !== id) : [...draft.off, id],
    })
  const row = { busy: downloading || Boolean(busy) }
  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title="Samples" aside={String(samples)}>
        {own > 0 && (
          <div className="px-4 py-3">
            <Segmented
              label="Samples"
              options={SOURCES}
              value={draft.source}
              onChange={(next) => onDraft({ ...draft, source: next })}
            />
          </div>
        )}
        <SettingsRow
          icon={AudioLinesIcon}
          title="My samples"
          value={own ? String(own) : undefined}
          sub={own ? undefined : "Record or write your own"}
          onClick={onSamples}
        />
      </SettingsSection>
      <SettingsSection title="Smart cleanup">
        {SMART_ENGINES.map((one) => (
          <ModelRow
            key={one.id}
            {...row}
            title={one.title}
            sub={one.sizeLabel}
            icon={SparklesIcon}
            status={engine(one.id)}
            on={!draft.off.includes(one.id)}
            held={state?.smartEngine === one.id}
            onToggle={toggle(one.id)}
            onDownload={() => onDownload(`smart:${one.id}`)}
            onRemove={() => onRemove(`smart:${one.id}`)}
          />
        ))}
      </SettingsSection>
      {heard > 0 && (
        <SettingsSection title="Transcription" aside={plural(heard, "recording", "recordings")}>
          {speechModelsFor(state).map((one) => {
            const id = one.id as HearerId
            return (
              <ModelRow
                key={id}
                {...row}
                title={one.title}
                sub={one.sizeLabel}
                icon={EarIcon}
                status={statusOf(state, id)}
                on={!draft.off.includes(id)}
                held={state?.selected === id || id === "apple"}
                onToggle={toggle(id)}
                onDownload={() => onDownload(id)}
                onRemove={() => onRemove(id)}
              />
            )
          })}
        </SettingsSection>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-2 px-5 text-[13px] text-destructive-ink">
          <CircleAlertIcon className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      <Button
        className="h-12 w-full rounded-full text-base"
        disabled={busy || !samples || !testing}
        onClick={onStart}
      >
        <FlaskConicalIcon aria-hidden />
        {testing ? `Test ${plural(testing, "model", "models")}` : "Start test"}
      </Button>
    </div>
  )
}

// --- the page -----------------------------------------------------------------------------------

function Earlier({ tests, onOpen }: { tests: DictationTest[]; onOpen: (id: string) => void }) {
  if (!tests.length) return null
  return (
    <SettingsSection title="Earlier">
      {tests.map((test) => {
        const scores = cleanScores(test)
        const first = scores.length > 1 ? scores[0] : undefined
        const heard = test.cleaners.length ? undefined : hearScores(test)[0]
        return (
          <button
            key={test.id}
            type="button"
            onClick={() => onOpen(test.id)}
            className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base">
                {first ? nameOf(first.id) : heard ? hearerName(heard.id) : "No model ran"}
              </span>
              <span className="block truncate text-[13px] text-muted-foreground">
                {test.state === "stopped" ? `Stopped · ${when(test)}` : when(test)}
              </span>
            </span>
            {heard?.accuracy !== undefined && (
              <span className="text-base font-semibold tabular-nums">
                {percentWords(heard.accuracy)}
              </span>
            )}
            {first && (
              <span className="text-base font-semibold tabular-nums">
                {first.right}
                <span className="font-normal text-muted-foreground">/{first.done}</span>
              </span>
            )}
          </button>
        )
      })}
    </SettingsSection>
  )
}

/** The page's whole drawing, for the screen and its stories alike. */
export function DictationTestView({
  latest,
  earlier,
  form,
  onSample,
  onNew,
  onStop,
  onRemove,
  onOpen,
}: {
  latest?: DictationTest
  earlier: DictationTest[]
  /** The form, drawn in the page until there is a test to show; then New test opens it. */
  form: ReactNode
  onSample: (test: DictationTest, sample: TestSample) => void
  onNew: () => void
  onStop: () => void
  onRemove: () => void
  onOpen: (id: string) => void
}) {
  if (!latest) return form
  return (
    <div className="flex flex-col gap-6">
      <DictationResults
        test={latest}
        onSample={(sample) => onSample(latest, sample)}
        onNew={onNew}
        onStop={onStop}
        onRemove={onRemove}
      />
      <Earlier tests={earlier} onOpen={onOpen} />
    </div>
  )
}
