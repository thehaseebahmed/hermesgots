/**
 * The forms an automation is set up with: what starts it, a step's own settings with where it goes
 * next, the sheet a new step is picked from, what turning it on allows, and a step read back from a
 * run. Ways are set with the phone's own picker, so linking two steps never takes a drag.
 */
import { BotIcon, CheckIcon, MinusIcon, PlusIcon, type LucideIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import {
  allowsOf,
  asText,
  fieldsOf,
  groupOf,
  isBack,
  targetsOf,
  toolOf,
  usableBy,
  whenWords,
  type Automation,
  type Catalogue,
  type Field,
  type Run,
  type RunStep,
  type Step,
  type StepChange,
  type StepKind,
  type StepOf,
  type When,
} from "@/lib/automation-plan"
import { PRESETS, PRESET_DEFAULT, PRESET_FIELD } from "@/lib/routine-plan"
import { choiceOf, scheduleOf, type SchedulePreset } from "@/lib/schedule"
import { cn } from "@/lib/utils"
import { FieldRow, InputChooser, NamedInputs, TestForm, ToolFields } from "./automation-inputs"
import { KIND_ICON, WHEN_ICON, botOf } from "./automation-marks"
import { entriesOf, tookWords } from "./automation-runs"
import { GroupState, type LoadTools } from "./automation-tools"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { INPUT, PageSheet, PillButton, SheetField } from "./page-frame"
import { SheetRow } from "./sheets"
import { FilterChips, WorkSpinner } from "./work-marks"

const BOX = "overflow-hidden rounded-2xl bg-muted ring-1 ring-transparent focus-within:ring-ring"

const TEXT = "block w-full resize-y bg-transparent px-4 py-3 text-base outline-none"

interface FormProps {
  automation: Automation
  bots: Bot[]
  tools?: Catalogue
  onChange: (more: StepChange) => void
  onPickTool: () => void
  onLoadTools: LoadTools
}

/** A step's settings. */
export function StepForm({
  step,
  onRemove,
  ...form
}: FormProps & { step: Step; onRemove: () => void }) {
  const { automation, onChange } = form
  return (
    <div className="flex flex-col gap-5">
      <SheetField label="Name">
        <input
          className={INPUT}
          value={step.title}
          onChange={(e) => onChange({ title: e.target.value })}
        />
      </SheetField>
      <KindForm step={step} {...form} />
      <PathsForm automation={automation} step={step} onChange={onChange} />
      <button
        type="button"
        onClick={onRemove}
        className="-mx-2 min-h-11 self-start rounded-full px-4 text-sm font-semibold whitespace-nowrap text-destructive-ink hover:bg-accent"
      >
        Remove step
      </button>
    </div>
  )
}

function KindForm({ step, ...form }: FormProps & { step: Step }) {
  const { automation, tools, onChange } = form
  const usable = usableBy(automation, step.id)
  switch (step.kind) {
    case "tool":
      return <ToolForm step={step} {...form} />
    case "ask":
      return (
        <>
          <BotField step={step} {...form} />
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">What to ask</span>
            <div className={BOX}>
              <textarea
                rows={4}
                className={TEXT}
                value={step.words}
                onChange={(e) => onChange({ words: e.target.value })}
              />
            </div>
          </label>
          <FieldRow label="Add to it">
            <NamedInputs
              inputs={step.inputs}
              usable={usable}
              onChange={(inputs) => onChange({ inputs })}
            />
          </FieldRow>
        </>
      )
    case "code":
      return (
        <>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Code</span>
            {tools?.code === false && (
              <span className="text-sm text-warning-ink">This host can’t run code</span>
            )}
            <div
              className={cn(
                BOX,
                "bg-terminal text-terminal-foreground",
                tools?.code === false && "opacity-50",
              )}
            >
              <textarea
                rows={6}
                spellCheck={false}
                autoCapitalize="off"
                disabled={tools?.code === false}
                className={cn(TEXT, "font-mono")}
                value={step.code}
                onChange={(e) => onChange({ code: e.target.value })}
              />
            </div>
          </label>
          <FieldRow label="Inputs">
            <NamedInputs
              inputs={step.inputs}
              usable={usable}
              onChange={(inputs) => onChange({ inputs })}
            />
          </FieldRow>
        </>
      )
    case "if":
      return <TestForm test={step.test} usable={usable} onChange={(test) => onChange({ test })} />
    case "each":
      return (
        <FieldRow label="List" note="100 at most">
          <InputChooser
            field={{ name: "List", label: "List", type: "json", required: true }}
            input={step.list}
            usable={usable}
            onChange={(list) => onChange({ list })}
          />
        </FieldRow>
      )
    case "repeat":
      return (
        <>
          <TestForm test={step.test} usable={usable} onChange={(test) => onChange({ test })} />
          <div className="flex items-center gap-1 rounded-2xl bg-muted py-1 pr-1 pl-4">
            <span className="min-w-0 flex-1 text-sm font-medium">Times at most</span>
            <Nudge
              label="Fewer times"
              icon={MinusIcon}
              off={step.times <= 1}
              go={() => onChange({ times: step.times - 1 })}
            />
            <span className="w-7 text-center font-semibold tabular-nums">{step.times}</span>
            <Nudge
              label="More times"
              icon={PlusIcon}
              off={step.times >= 50}
              go={() => onChange({ times: step.times + 1 })}
            />
          </div>
        </>
      )
  }
}

function ToolForm({
  step,
  automation,
  bots,
  tools,
  onChange,
  onPickTool,
  onLoadTools,
}: FormProps & { step: StepOf<"tool"> }) {
  const tool = toolOf(step, tools)
  const group = groupOf(step, tools)
  // Without its schema, what the step already holds is still shown.
  const fields: Field[] = tool
    ? fieldsOf(tool.schema)
    : [...new Set([...step.required, ...Object.keys(step.inputs)])].map((name) => ({
        name,
        label: name,
        type: "json",
        required: step.required.includes(name),
      }))
  return (
    <>
      <div className="rounded-2xl bg-muted p-1">
        <SheetRow
          lead={<CoinFace coin={botOf(bots, step.bot)} size={36} />}
          title={step.tool || "Pick a tool"}
          sub={[step.server ?? "Built-in", botOf(bots, step.bot).name].join(" · ")}
          end={<span className="mr-2 text-sm text-muted-foreground">Change</span>}
          onClick={onPickTool}
        />
      </div>
      {group && group.state !== "ready" && (
        <GroupState bot={step.bot} group={group} onLoadTools={onLoadTools} />
      )}
      <ToolFields
        key={step.tool}
        fields={fields}
        inputs={step.inputs}
        usable={usableBy(automation, step.id)}
        onChange={(inputs) => onChange({ inputs })}
      />
    </>
  )
}

/** Which bot a step asks. */
function BotField({ step, bots, tools, onChange }: FormProps & { step: StepOf<"ask"> }) {
  const [picking, setPicking] = useState(!step.bot)
  const ids = tools?.bots.map((b) => b.bot) ?? bots.map((b) => b.id)
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">Who</span>
      <div className="rounded-2xl bg-muted p-1">
        {(picking ? ids : [step.bot]).map((id) => {
          const bot = botOf(bots, id)
          return (
            <SheetRow
              key={id}
              lead={<CoinFace coin={bot} size={36} />}
              title={bot.name}
              end={
                picking && id === step.bot ? (
                  <CheckIcon aria-hidden className="mr-2 size-5" />
                ) : !picking ? (
                  <span className="mr-2 text-sm text-muted-foreground">Change</span>
                ) : undefined
              }
              onClick={() => {
                if (picking) onChange({ bot: id })
                setPicking(!picking)
              }}
            />
          )
        })}
      </div>
    </div>
  )
}

/** Where a step goes next: once, or once for each of its ways. */
function PathsForm({
  automation,
  step,
  onChange,
}: {
  automation: Automation
  step: Step
  onChange: (more: StepChange) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      {step.paths.map((path) => (
        <label key={path.id} className="flex items-center gap-2 rounded-2xl bg-muted py-1 pl-4">
          <span className="shrink-0 text-sm font-medium">{path.name || "Then"}</span>
          <select
            aria-label={path.name ? `After ${path.name}, go to` : "Go to"}
            value={path.to ?? ""}
            onChange={(e) =>
              onChange({
                paths: step.paths.map((p) =>
                  p.id === path.id ? { ...p, to: e.target.value || null } : p,
                ),
              })
            }
            className="h-11 w-0 min-w-0 flex-1 truncate rounded-xl bg-transparent px-2 text-right text-base text-muted-foreground outline-none focus:bg-background"
          >
            {automation.steps
              .filter(
                // A way the host already holds stays listed, whatever the app would offer.
                (s) =>
                  s.id === path.to ||
                  targetsOf(automation, step.id, path.id).some((t) => t.id === s.id),
              )
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id === step.id
                    ? "Nothing yet"
                    : isBack(automation, step.id, s.id)
                      ? `Back to ${s.title}`
                      : s.title}
                </option>
              ))}
            <option value="">The end</option>
          </select>
        </label>
      ))}
    </div>
  )
}

function Nudge({
  label,
  icon: Icon,
  off,
  go,
}: {
  label: string
  icon: LucideIcon
  off: boolean
  go: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={off}
      onClick={go}
      className="inline-flex size-11 items-center justify-center rounded-full text-foreground hover:bg-accent disabled:opacity-40"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  )
}

const KINDS: [StepKind, string, string][] = [
  ["tool", "Use a tool", "Any tool a bot has switched on"],
  ["ask", "Ask a bot", "Its answer is the result"],
  ["code", "Run code", "JavaScript"],
  ["if", "If", "One way or the other"],
  ["each", "For each", "The same steps for every item"],
  ["repeat", "Repeat until", "The same steps until a test holds"],
]

export function AddSheet({
  after,
  code,
  onPick,
  onClose,
}: {
  /** Where the step goes, in words. */
  after: string
  /** Whether the host can run code. */
  code: boolean
  onPick: (kind: StepKind) => void
  onClose: () => void
}) {
  return (
    <PageSheet title="Add a step" sub={after} onClose={onClose}>
      <div className="flex flex-col">
        {KINDS.map(([kind, title, sub]) => {
          const off = kind === "code" && !code
          return (
            <SheetRow
              key={kind}
              icon={kind === "ask" ? BotIcon : KIND_ICON[kind]}
              title={title}
              sub={off ? "This host can’t run code" : sub}
              onClick={off ? undefined : () => onPick(kind)}
            />
          )
        })}
      </div>
    </PageSheet>
  )
}

const fieldOf = (schedule: string) => {
  const { preset, count, time, expr } = choiceOf(schedule)
  const at = { daily: time, weekdays: time, custom: expr }
  return { preset, at: preset in at ? at[preset as keyof typeof at] : String(count) }
}

const stored = (preset: SchedulePreset, at: string) =>
  scheduleOf({ preset, count: Number(at), time: at, expr: at })

const WHENS: Record<When["kind"], string> = { hand: "Manual trigger", clock: "Timer" }

export function WhenForm({ when, onChange }: { when: When; onChange: (when: When) => void }) {
  // The timer's fields as typed, kept while Manual trigger is looked at.
  const [{ preset, at }, setField] = useState(() =>
    fieldOf(when.kind === "clock" ? when.schedule : stored("daily", PRESET_DEFAULT.daily)),
  )
  const clock = (preset: SchedulePreset, at: string) => {
    setField({ preset, at })
    onChange({ kind: "clock", schedule: stored(preset, at) })
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col">
        {(Object.keys(WHENS) as When["kind"][]).map((kind) => (
          <SheetRow
            key={kind}
            icon={WHEN_ICON[kind]}
            title={WHENS[kind]}
            end={when.kind === kind ? <CheckIcon aria-hidden className="mr-2 size-5" /> : undefined}
            onClick={() => (kind === "clock" ? clock(preset, at) : onChange({ kind }))}
          />
        ))}
      </div>
      {when.kind === "clock" && (
        <>
          <FilterChips
            label="How often"
            value={preset}
            onChange={(p) => clock(p, PRESET_DEFAULT[p])}
            items={(Object.keys(PRESETS) as SchedulePreset[]).map((key) => ({
              key,
              name: PRESETS[key],
            }))}
            className="flex-wrap"
          />
          <SheetField label={PRESET_FIELD[preset]}>
            <input
              className={cn(INPUT, preset === "custom" && "font-mono")}
              value={at}
              onChange={(e) => clock(preset, e.target.value)}
            />
          </SheetField>
          <span className="text-sm text-muted-foreground">
            {whenWords(when)}, by the host’s clock
          </span>
        </>
      )}
    </div>
  )
}

/** What turning it on allows, asked before it does. */
export function AllowSheet({
  automation,
  bots,
  tryIt,
  onAllow,
  onClose,
}: {
  automation: Automation
  bots: Bot[]
  /** Whether a run starts once it is on. */
  tryIt: boolean
  onAllow: () => void
  onClose: () => void
}) {
  return (
    <PageSheet title={`Turn on “${automation.name}”?`} onClose={onClose}>
      <p className="text-muted-foreground">With nobody asked, it may use:</p>
      {allowsOf(automation).map(({ bot, servers, tools, asked }) => (
        <div key={bot} className="flex gap-3">
          <CoinFace coin={botOf(bots, bot)} size={36} />
          <div className="min-w-0">
            <p className="font-semibold">{botOf(bots, bot).name}</p>
            <ul className="text-sm break-words">
              {servers.map((s) => (
                <li key={s}>Every tool on {s} (MCP server)</li>
              ))}
              {tools.map((t) => (
                <li key={t}>The {t} tool</li>
              ))}
              {asked && <li>The bot itself, to answer questions</li>}
            </ul>
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <PillButton size={44} dark className="flex-1" onClick={onAllow}>
          {tryIt ? "Turn on and try" : "Turn on"}
        </PillButton>
        <PillButton size={44} className="flex-1" onClick={onClose}>
          Keep off
        </PillButton>
      </div>
    </PageSheet>
  )
}

const ERROR =
  "max-h-60 overflow-auto rounded-2xl bg-terminal px-4 py-3 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap text-terminal-foreground"

/** What a step at work or failed has to say. */
export function RunNote({
  entry,
  onRetry,
  className,
}: {
  entry: RunStep
  onRetry?: () => void
  className?: string
}) {
  if (entry.state !== "failed")
    return (
      <p className={cn("flex items-center gap-2 text-sm text-muted-foreground", className)}>
        <WorkSpinner className="size-4 shrink-0" />
        Running
      </p>
    )
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <pre className={ERROR}>{entry.error}</pre>
      {onRetry && (
        <PillButton size={44} dark className="self-start" onClick={onRetry}>
          Try again
        </PillButton>
      )}
    </div>
  )
}

/** A step read back from a run: what it returned each time, and the way to change it. */
export function StepSaid({
  step,
  run,
  onReadStep,
  onRetry,
  onEdit,
}: {
  step: Step
  run: Run
  onReadStep: ReadStep
  onRetry: () => void
  onEdit: () => void
}) {
  const entries = entriesOf(run.steps, step.id)
  const looped = entries.length > 1 || entries.some((e) => e.item !== undefined)
  return (
    <div className="flex flex-col gap-4">
      {!entries.length && (
        <p className="text-muted-foreground">
          {run.state === "running" ? "Not its turn yet." : "It didn’t run."}
        </p>
      )}
      {entries.map((entry, i) => {
        const facts = [
          step.paths.find((p) => p.id === entry.went)?.name,
          tookWords(entry),
          entry.cut && "Cut short",
        ].filter(Boolean)
        return (
          <section key={i} className="flex flex-col gap-1.5">
            {looped && (
              <h3 className="text-sm font-semibold break-words">
                {entry.item === undefined ? `Round ${entry.round}` : `Item ${entry.round}`}
                {entry.item !== undefined && (
                  <span className="line-clamp-2 font-normal text-muted-foreground">
                    {asText(entry.item)}
                  </span>
                )}
              </h3>
            )}
            {entry.state !== "done" ? (
              <RunNote entry={entry} onRetry={i === entries.length - 1 ? onRetry : undefined} />
            ) : (
              entry.result !== null &&
              entry.result !== undefined && (
                <Result
                  key={entry.seq}
                  result={entry.result}
                  onAll={entry.more ? () => onReadStep(entry) : undefined}
                />
              )
            )}
            {facts.length > 0 && (
              <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>
            )}
          </section>
        )
      })}
      <PillButton size={44} className="self-start" onClick={onEdit}>
        Change this step
      </PillButton>
    </div>
  )
}

/** Reads a step's whole result. Rejects, having said why, where it couldn't. */
export type ReadStep = (entry: RunStep) => Promise<unknown>

/**
 * A result, always as text: what a tool or a bot returned is never markup. `onAll` is there where this
 * is only its start.
 */
function Result({ result, onAll }: { result: unknown; onAll?: () => Promise<unknown> }) {
  const [all, setAll] = useState<{ result: unknown }>()
  const [reading, setReading] = useState(false)
  const shown = all ? all.result : result
  return (
    <>
      <p
        className={cn(
          "max-h-60 overflow-auto break-words whitespace-pre-wrap",
          typeof shown !== "string" && "rounded-2xl bg-muted px-4 py-3 font-mono text-[13px]",
        )}
      >
        {asText(shown)}
        {onAll && !all && "…"}
      </p>
      {onAll && !all && (
        <PillButton
          size={44}
          className="self-start"
          disabled={reading}
          onClick={() => {
            setReading(true)
            onAll()
              .then(
                (whole) => setAll({ result: whole }),
                () => undefined,
              )
              .finally(() => setReading(false))
          }}
        >
          Show all of it
        </PillButton>
      )}
    </>
  )
}

/** A pane beside the map on a wide screen: one heading, and what stands under it. */
export function Pane({
  title,
  onBack,
  children,
}: {
  title: string
  onBack: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 px-5 pt-3 pb-8">
      <header className="flex min-h-11 items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
        {onBack}
      </header>
      {children}
    </div>
  )
}
