/**
 * The forms an automation is set up with: what starts it, a step's own settings with the ways it can
 * end, and the sheet a new step is picked from. Paths are set with the
 * phone's own picker, so linking two steps never takes a drag.
 */
import {
  BotIcon,
  CheckIcon,
  CopyIcon,
  LinkIcon,
  MinusIcon,
  PlusIcon,
  SendIcon,
  TerminalIcon,
  UserIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import { copyText, useCopied } from "@/lib/copied"
import { cn } from "@/lib/utils"
import {
  pointed,
  stepById,
  whoLine,
  type Automation,
  type Path,
  type Step,
  type StepKind,
  type StepRun,
  type When,
  type WhenKind,
} from "./automation-data"
import { WHEN_ICON } from "./automation-marks"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"

import { Acts, INPUT, PageSheet, PillButton, SheetField, type Act } from "./page-frame"
import { PRESETS, PRESET_DEFAULT, PRESET_FIELD, presetWords, type Preset } from "./routines-data"
import { SheetRow } from "./sheets"
import { FilterChips, WorkSpinner } from "./work-marks"

const WORDS_LABEL: Record<StepKind, string> = {
  bot: "What it does",
  script: "Command",
  you: "What it asks you",
  send: "What to send",
}

const BOX = "overflow-hidden rounded-2xl bg-muted ring-1 ring-transparent focus-within:ring-ring"

/** A step's settings. */
export function StepForm({
  automation,
  bots: all,
  step,
  onChange,
  onRemove,
}: {
  automation: Automation
  bots: Bot[]
  step: Step
  onChange: (more: Partial<Step>) => void
  onRemove?: () => void
}) {
  const [picking, setPicking] = useState(false)
  const bots = all.filter((b) => b.host === automation.host)
  return (
    <div className="flex flex-col gap-5">
      <SheetField label="Name">
        <input
          className={INPUT}
          value={step.title}
          onChange={(e) => onChange({ title: e.target.value })}
        />
      </SheetField>
      {(step.kind === "bot" || step.kind === "send") && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{step.kind === "bot" ? "Who" : "Where to"}</span>
          <div className="rounded-2xl bg-muted p-1">
            {(picking ? bots : bots.filter((b) => b.id === step.who)).map((b) => (
              <SheetRow
                key={b.id}
                lead={<CoinFace coin={b} size={36} />}
                title={b.name}
                end={
                  picking && b.id === step.who ? (
                    <CheckIcon aria-hidden className="mr-2 size-5" />
                  ) : !picking ? (
                    <span className="mr-2 text-sm text-muted-foreground">Change</span>
                  ) : undefined
                }
                onClick={() => {
                  if (picking) onChange({ who: b.id, to: undefined })
                  setPicking(!picking)
                }}
              />
            ))}
            {step.kind === "send" && (picking || !step.who) && (
              <SheetRow
                icon={LinkIcon}
                title="A web address"
                end={
                  picking && !step.who ? (
                    <CheckIcon aria-hidden className="mr-2 size-5" />
                  ) : !picking ? (
                    <span className="mr-2 text-sm text-muted-foreground">Change</span>
                  ) : undefined
                }
                onClick={() => {
                  if (picking) onChange({ who: undefined, to: step.to ?? "" })
                  setPicking(!picking)
                }}
              />
            )}
          </div>
        </div>
      )}
      {step.kind === "send" && !step.who && (
        <SheetField label="Web address">
          <input
            className={INPUT}
            inputMode="url"
            value={step.to ?? ""}
            onChange={(e) => onChange({ to: e.target.value })}
          />
        </SheetField>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{WORDS_LABEL[step.kind]}</span>
        <div className={cn(BOX, step.kind === "script" && "bg-terminal text-terminal-foreground")}>
          <textarea
            rows={step.kind === "bot" ? 4 : 2}
            value={step.words}
            onChange={(e) => onChange({ words: e.target.value })}
            className={cn(
              "block w-full resize-none bg-transparent px-4 py-3 text-base outline-none",
              step.kind === "script" && "font-mono",
            )}
          />
        </div>
      </label>
      <PathsForm automation={automation} step={step} onChange={(paths) => onChange({ paths })} />
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="-mx-2 min-h-11 self-start rounded-full px-4 text-sm font-semibold whitespace-nowrap text-destructive-ink hover:bg-accent"
        >
          Remove step
        </button>
      )}
    </div>
  )
}

const END = "end"

/** The ways a step can end, and where each goes on to. */
function PathsForm({
  automation,
  step,
  onChange,
}: {
  automation: Automation
  step: Step
  onChange: (paths: Path[]) => void
}) {
  const { paths } = step
  const set = (id: string, more: Partial<Path>) =>
    onChange(paths.map((p) => (p.id === id ? { ...p, ...more } : p)))
  const goTo = (p: Path, to: string) =>
    set(p.id, pointed(automation, step.id, p, to === END ? null : to))
  const only = paths.length === 1 && !paths[0].name
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{only ? "Then" : "It can end with"}</span>
      {paths.map((p) => (
        <div key={p.id} className="flex flex-col gap-1 rounded-2xl bg-muted p-1">
          <div className="flex items-center">
            {!only && (
              <input
                aria-label="A way it can end"
                className="h-11 w-0 min-w-0 flex-[2] rounded-xl bg-transparent px-3 text-base font-medium outline-none focus:bg-background"
                value={p.name}
                placeholder="Passed"
                onChange={(e) => set(p.id, { name: e.target.value })}
              />
            )}
            <select
              aria-label={p.name ? `After ${p.name}, go to` : "Go to"}
              value={p.to ?? END}
              onChange={(e) => goTo(p, e.target.value)}
              className="h-11 w-0 min-w-0 flex-[3] truncate rounded-xl bg-transparent px-2 text-base text-muted-foreground outline-none focus:bg-background"
            >
              {automation.steps.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
              <option value={END}>The end</option>
            </select>
            {!only && (
              <button
                type="button"
                aria-label={`Remove ${p.name || "this way"}`}
                onClick={() => {
                  const rest = paths.filter((x) => x.id !== p.id)
                  onChange(rest.length === 1 ? [{ ...rest[0], name: "" }] : rest)
                }}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
              >
                <XIcon aria-hidden className="size-4" />
              </button>
            )}
          </div>
          {p.times && (
            <div className="flex items-center gap-1 pl-3 text-sm text-muted-foreground">
              <span className="min-w-0 flex-1 truncate">Times before it stops</span>
              <Nudge
                label="Fewer times"
                icon={MinusIcon}
                off={p.times < 2}
                go={() => set(p.id, { times: (p.times ?? 2) - 1 })}
              />
              <span className="w-5 text-center font-semibold text-foreground tabular-nums">
                {p.times}
              </span>
              <Nudge
                label="More times"
                icon={PlusIcon}
                off={p.times > 8}
                go={() => set(p.id, { times: (p.times ?? 1) + 1 })}
              />
            </div>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...paths.map((p) => (p.name ? p : { ...p, name: "Passed" })),
            { id: `p${Date.now()}`, name: "Failed", to: null },
          ])
        }
        className="inline-flex min-h-11 items-center gap-2 self-start rounded-full px-3 text-sm font-semibold whitespace-nowrap hover:bg-accent"
      >
        <PlusIcon aria-hidden className="size-4" />
        Another way it can end
      </button>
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

const KINDS: [StepKind, LucideIcon, string, string][] = [
  ["bot", BotIcon, "Ask a bot", "It gets what the last step said"],
  ["script", TerminalIcon, "Run a script", "On the host, without a bot"],
  ["you", UserIcon, "Ask me", "Waits for your answer"],
  ["send", SendIcon, "Send it on", "To a chat or a web address"],
]

const FRESH: Record<StepKind, Pick<Step, "title" | "words" | "who">> = {
  bot: { title: "New step", words: "", who: "hermes" },
  script: { title: "Run a script", words: "" },
  you: { title: "Ask me", words: "" },
  send: {
    title: "Send it on",
    words: "What the last step said",
    who: "hermes",
  },
}

export function AddSheet({
  after,
  onPick,
  onClose,
}: {
  /** Where the step goes, in words. */
  after: string
  onPick: (step: Omit<Step, "id" | "paths">) => void
  onClose: () => void
}) {
  return (
    <PageSheet title="Add a step" sub={after} onClose={onClose}>
      <div className="flex flex-col">
        {KINDS.map(([kind, icon, title, sub]) => (
          <SheetRow
            key={kind}
            icon={icon}
            title={title}
            sub={sub}
            onClick={() => onPick({ kind, ...FRESH[kind] })}
          />
        ))}
      </div>
    </PageSheet>
  )
}

const WHENS: Record<WhenKind, { title: string; sub: string; fresh: Omit<When, "kind"> }> = {
  clock: {
    title: "On a schedule",
    sub: "Like a routine",
    fresh: { title: "Every day at 08:00", sub: "On a schedule", preset: "daily", at: "08:00" },
  },
  event: {
    title: "Something happens",
    sub: "A service calls its web address",
    fresh: { title: "Something happens", sub: "From a service" },
  },
  after: {
    title: "Another automation ends",
    sub: "It gets what that one said",
    fresh: { title: "After Weekly update", sub: "Another automation" },
  },
  hand: {
    title: "Only when I say so",
    sub: "Try it, or ask a bot to run it",
    fresh: { title: "Only when I say so", sub: "Try it, or ask a bot" },
  },
}

export function WhenForm({
  automation,
  others,
  onChange,
}: {
  automation: Automation
  /** The automations one can start after. */
  others: Automation[]
  onChange: (w: When) => void
}) {
  const { when } = automation
  const { copied, noteCopied } = useCopied()
  const address = `home-server/webhooks/${automation.id}`
  // What each kind held, so a look at another one loses nothing.
  const [held, setHeld] = useState<Partial<Record<WhenKind, When>>>({ [when.kind]: when })
  const set = (more: Partial<When>) => {
    const next = { ...when, ...more }
    setHeld({ ...held, [next.kind]: next })
    onChange(next)
  }
  const clock = (preset: Preset, at: string) => set({ preset, at, title: presetWords(preset, at) })
  const preset = when.preset ?? "daily"
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col">
        {(Object.keys(WHENS) as WhenKind[]).map((kind) => (
          <SheetRow
            key={kind}
            icon={WHEN_ICON[kind]}
            title={WHENS[kind].title}
            sub={WHENS[kind].sub}
            end={when.kind === kind ? <CheckIcon aria-hidden className="mr-2 size-5" /> : undefined}
            onClick={() => onChange(held[kind] ?? { kind, ...WHENS[kind].fresh })}
          />
        ))}
      </div>
      {when.kind === "event" && (
        <>
          <SheetField label="Name">
            <input
              className={INPUT}
              value={when.title}
              onChange={(e) => set({ title: e.target.value })}
            />
          </SheetField>
          <SheetField label="Web address">
            <span className="flex h-12 items-center gap-2 rounded-2xl bg-muted pr-1 pl-4 font-mono text-[13px]">
              <span className="min-w-0 flex-1 truncate">{address}</span>
              <button
                type="button"
                aria-label={copied ? "Copied" : "Copy the web address"}
                onClick={() => void copyText(address, noteCopied)}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
              >
                {copied ? (
                  <CheckIcon aria-hidden className="size-4" />
                ) : (
                  <CopyIcon aria-hidden className="size-4" />
                )}
              </button>
            </span>
          </SheetField>
          <SheetField label="Only if" note="Optional">
            <input
              className={cn(INPUT, "font-mono text-base")}
              value={when.only ?? ""}
              onChange={(e) => set({ only: e.target.value })}
            />
          </SheetField>
        </>
      )}
      {when.kind === "clock" && (
        <>
          <FilterChips
            label="How often"
            value={preset}
            onChange={(p) => clock(p, PRESET_DEFAULT[p])}
            items={(Object.keys(PRESETS) as Preset[]).map((k) => ({
              key: k,
              name: PRESETS[k],
            }))}
            className="flex-wrap"
          />
          <SheetField label={PRESET_FIELD[preset]}>
            <input
              className={cn(INPUT, preset === "custom" && "font-mono")}
              value={when.at ?? ""}
              onChange={(e) => clock(preset, e.target.value)}
            />
          </SheetField>
        </>
      )}
      {when.kind === "after" && (
        <SheetField label="Which one">
          <select
            className={INPUT}
            value={when.title}
            onChange={(e) => set({ title: e.target.value })}
          >
            {others
              .filter((a) => a.id !== automation.id)
              .map((a) => (
                <option key={a.id} value={`After ${a.name}`}>
                  {a.name}
                </option>
              ))}
          </select>
        </SheetField>
      )}
    </div>
  )
}

/** What a step in a run has to say: what it is on, why it stopped, or the question it waits with. */
export function RunNote({
  automation,
  bots,
  step,
  run,
  acts,
  onAnswer,
  className,
}: {
  automation: Automation
  bots: Bot[]
  step: Step
  run: StepRun
  /** The moves a stopped step offers. */
  acts?: Act[]
  onAnswer?: (path: Path, words: string) => void
  className?: string
}) {
  if (run.is === "waits") return <Asking step={step} onAnswer={onAnswer} className={className} />
  const back = step.paths.find((p) => p.times)
  if (run.is === "failed")
    return (
      <div className={cn("flex flex-col gap-3", className)}>
        <p className="text-sm font-medium text-destructive-ink">
          {back
            ? `Failed ${run.round ?? 1} times. ${nameOf(automation, bots, back)} couldn’t fix it.`
            : "It failed."}
        </p>
        <pre className="overflow-x-auto rounded-2xl bg-terminal px-4 py-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap text-terminal-foreground">
          {run.said}
        </pre>
        {acts && <Acts acts={acts} size={44} />}
      </div>
    )
  return (
    <p className={cn("flex items-start gap-2 text-sm text-muted-foreground", className)}>
      {run.is === "now" && <WorkSpinner className="mt-0.5 size-4 shrink-0" />}
      <span className="min-w-0">{run.said}</span>
    </p>
  )
}

/** Who a way back sends the work to. */
const nameOf = (a: Automation, bots: Bot[], p: Path) => {
  const s = stepById(a, p.to)
  return s?.kind === "bot" ? whoLine(s, bots) : (s?.title ?? "It")
}

/** A step that waits on you: its question, then its answers, or a box where it takes words. */
function Asking({
  step,
  onAnswer,
  className,
}: {
  step: Step
  onAnswer?: (path: Path, words: string) => void
  className?: string
}) {
  const [words, setWords] = useState("")
  const named = step.paths.filter((p) => p.name)
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <p className="font-medium">{step.words}</p>
      {named.length > 0 ? (
        <Acts
          size={44}
          acts={named.map((p, i) => ({ t: p.name, dark: !i, go: () => onAnswer?.(p, p.name) }))}
        />
      ) : (
        <div className="flex items-center gap-2">
          <input
            aria-label="Your answer"
            className={cn(INPUT, "min-w-0 flex-1")}
            value={words}
            placeholder="Your answer"
            onChange={(e) => setWords(e.target.value)}
          />
          <PillButton
            size={44}
            dark
            disabled={!words.trim()}
            onClick={() => onAnswer?.(step.paths[0], words.trim())}
          >
            Answer
          </PillButton>
        </div>
      )}
    </div>
  )
}

/** A step read back from a run: all it said, and the way to change it for next time. */
export function StepSaid({
  automation,
  bots,
  step,
  run,
  acts,
  onAnswer,
  onChat,
  onEdit,
}: {
  automation: Automation
  bots: Bot[]
  step: Step
  /** Nothing where the run hasn't come to it. */
  run?: StepRun
  acts?: Act[]
  onAnswer?: (path: Path, words: string) => void
  onChat: () => void
  onEdit: () => void
}) {
  const went = step.paths.find((p) => p.id === run?.went)
  const facts = [went?.name, run?.took, run?.round && `try ${run.round}`].filter(Boolean)
  return (
    <div className="flex flex-col gap-4">
      {!run ? (
        <p className="text-muted-foreground">Not its turn yet.</p>
      ) : run.is === "done" ? (
        <div className="flex flex-col gap-1">
          <p
            className={cn("whitespace-pre-wrap", step.kind === "script" && "font-mono text-[15px]")}
          >
            {run.said}
          </p>
          {facts.length > 0 && <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>}
        </div>
      ) : (
        <RunNote
          automation={automation}
          bots={bots}
          step={step}
          run={run}
          acts={acts}
          onAnswer={onAnswer}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {run?.is !== "failed" && run && step.kind === "bot" && (
          <PillButton size={44} dark onClick={onChat}>
            Open the chat
          </PillButton>
        )}
        <PillButton size={44} onClick={onEdit}>
          Change this step
        </PillButton>
      </div>
    </div>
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
