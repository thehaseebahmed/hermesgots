/**
 * One automation: its steps as a list, its map, its settings and its runs. It draws what it is given
 * and keeps only what is open on screen, so a screen with host data drives it as the stories do.
 */
import {
  CheckIcon,
  CopyIcon,
  HistoryIcon,
  MapIcon,
  PencilIcon,
  PlayIcon,
  SquareIcon,
  Trash2Icon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { useCallback, useRef, useState } from "react"

import {
  insertStep,
  needsOf,
  newStep,
  onwardOf,
  pickedTool,
  pointTo,
  removeStep,
  stepById,
  whenWords,
  type Automation,
  type Catalogue,
  type Run,
  type RunRow,
  type StepChange,
  type StepKind,
  type Tool,
  type ToolGroup,
} from "@/lib/automation-plan"
import { cn } from "@/lib/utils"
import { Switch } from "@/components/ui/switch"
import type { Stays } from "@/lib/automation-draft"
import { AutomationMap } from "./automation-canvas"
import { AutomationList } from "./automation-list"
import { subOf } from "./automation-marks"
import {
  AddSheet,
  AllowSheet,
  Pane,
  StepForm,
  StepSaid,
  WhenForm,
  type ReadStep,
} from "./automation-parts"
import { dateWords, setOffWords, stateWords } from "./automation-runs"
import { ToolPicker, type LoadTools } from "./automation-tools"
import type { Bot } from "./bots"
import { FloatButton } from "./float-button"
import { Toast } from "./hub"
import { MoreButton, OptionsMenu } from "./options-menu"
import {
  BackButton,
  FootSlot,
  INPUT,
  PageFrame,
  PageSheet,
  PillButton,
  SheetField,
} from "./page-frame"
import { useDevice } from "./responsive"
import { SheetRow } from "./sheets"
import { WorkSpinner } from "./work-marks"

export interface AutomationActions {
  /** An edit, on every keystroke: the caller keeps it and saves it. */
  change: (next: Automation) => void
  /** Switches it on or off. A promise that rejects holds back the run Try it asked for. */
  turn: (on: boolean) => void | Promise<unknown>
  tryIt: () => void
  stop: () => void
  /** Opens a run by its id, or with nothing, leaves the one that is open. */
  openRun: (id: string | undefined) => void
  copy: () => void
  remove: () => void
  back: () => void
}

/** What is open when the view first draws. */
export interface AutomationOpens {
  /** A step's id, or "when". */
  picked?: string
  adding?: { from: string; path: string | null }
  sheet?: "map" | "runs" | "delete" | "tools" | "allow"
  /** The side path that stands open. */
  way?: string
}

export interface AutomationViewProps {
  automation: Automation
  /** What Back says, where it isn't "Routines". */
  backTo?: string
  /** The coins and names of the catalogue's bots, by the same ids. */
  bots: Bot[]
  /** Nothing while the host's list is being read. */
  tools?: Catalogue
  /** The run that is open. */
  run?: Run
  /** Its past runs, newest first. */
  runs: RunRow[]
  actions: AutomationActions
  /** Connects one server and resolves once `tools` holds its group. */
  onLoadTools: LoadTools
  /** Reads the whole of a result the open run holds only the start of. */
  onReadStep: ReadStep
  /** Another device changed it under an edit made here: told which of the two stays. */
  onSettle?: (stays: Stays) => void
  opens?: AutomationOpens
  toast?: string
}

type Sheet = "" | "menu" | "rename" | "allow-try" | NonNullable<AutomationOpens["sheet"]>

/**
 * The view in a frame of its own, as the stories draw it. A live hub places the same parts in its
 * slots (`useAutomationParts`).
 */
export function AutomationView({ bot, ...props }: AutomationViewProps & { bot: Bot }) {
  const phone = useDevice() === "phone"
  const { head, body, foot, over } = useAutomationParts(props)
  return (
    <PageFrame current="routines" bot={bot} foot={foot} over={over}>
      {phone ? (
        <div className="flex flex-col">
          <div className="sticky top-0 z-10 bg-background">{head}</div>
          {body}
        </div>
      ) : (
        <div className="flex h-full flex-col">
          {head}
          {body}
        </div>
      )}
    </PageFrame>
  )
}

/** The view's head, content, phone foot and overlays, for whoever frames them. */
// oxlint-disable-next-line react/only-export-components
export function useAutomationParts({
  automation,
  backTo,
  bots,
  tools,
  run,
  runs,
  actions,
  onLoadTools,
  onReadStep,
  onSettle,
  opens = {},
  toast,
}: AutomationViewProps) {
  const device = useDevice()
  const phone = device === "phone"
  const [picked, setPicked] = useState<string | undefined>(opens.picked)
  const [adding, setAdding] = useState(opens.adding ?? null)
  const [sheet, setSheet] = useState<Sheet>(opens.sheet ?? "")
  const menuFrom = useRef<HTMLElement | null>(null)
  // A run is read on the automation as it ran.
  const shown = run?.automation ?? automation

  const add = useCallback((from: string, path: string | null) => setAdding({ from, path }), [])
  const pick = useCallback((id: string) => {
    setSheet("")
    setPicked(id)
  }, [])
  const link = (from: string, to: string) => {
    const step = stepById(automation, from)
    actions.change(
      step ? pointTo(automation, from, onwardOf(step)!.id, to) : { ...automation, first: to },
    )
  }
  const change = (id: string, more: StepChange) =>
    actions.change({
      ...automation,
      steps: automation.steps.map((s) => (s.id === id ? ({ ...s, ...more } as typeof s) : s)),
    })
  const insert = (kind: StepKind, more?: StepChange) => {
    const next = insertStep(automation, adding!.from, adding!.path, newStep(kind, more))
    actions.change(next.automation)
    setAdding(null)
    setSheet("")
    setPicked(next.id)
  }
  const pickTool = (from: string, group: ToolGroup, tool: Tool) => {
    const made = pickedTool(from, group, tool)
    if (adding) return insert("tool", made)
    const held = stepById(automation, picked!)
    // A title typed by hand stays.
    const title = held?.kind === "tool" && held.title !== held.tool ? held.title : made.title
    change(picked!, { ...made, title })
    setSheet("")
  }
  const close = () => {
    setPicked(undefined)
    setSheet("")
  }
  const open = (id: string | undefined) => {
    close()
    actions.openRun(id)
  }
  const tryIt = () => {
    close()
    if (automation.on) actions.tryIt()
    else setSheet("allow-try")
  }
  const stop = () => {
    close()
    actions.stop()
  }
  const allow = (thenTry: boolean) => {
    setSheet("")
    void Promise.resolve(actions.turn(true)).then(thenTry ? actions.tryIt : undefined, () => {})
  }

  const needs = needsOf(automation, tools)
  const unfinished = Object.keys(needs).length
  const ready = automation.steps.length > 0 && !unfinished
  const running = run?.state === "running"
  const step = picked ? stepById(shown, picked) : undefined

  const after = (() => {
    if (!adding) return ""
    const from = stepById(automation, adding.from)
    const path = from?.paths.find((p) => p.id === adding.path)
    const title = from?.title ?? whenWords(automation.when)
    return `After ${title}${path?.name ? `: ${path.name}` : ""}`
  })()

  /** What a tapped step opens: its settings, or in a run, what it returned. */
  const detail = run ? (
    step && (
      <StepSaid
        step={step}
        run={run}
        onReadStep={onReadStep}
        onRetry={tryIt}
        onEdit={() => actions.openRun(undefined)}
      />
    )
  ) : picked === "when" ? (
    <WhenForm when={automation.when} onChange={(when) => actions.change({ ...automation, when })} />
  ) : (
    step && (
      <StepForm
        key={step.id}
        automation={automation}
        bots={bots}
        tools={tools}
        step={step}
        onChange={(more) => change(step.id, more)}
        onPickTool={() => setSheet("tools")}
        onLoadTools={onLoadTools}
        onRemove={() => {
          actions.change(removeStep(automation, step.id))
          setPicked(undefined)
        }}
      />
    )
  )
  const detailTitle = step?.title ?? "What starts it"

  const line = run
    ? `${stateWords(run)} · ${dateWords(run.started_at)}`
    : unfinished
      ? `${unfinished === 1 ? "1 step isn’t" : `${unfinished} steps aren’t`} finished`
      : !automation.on
        ? "Off"
        : automation.next_at
          ? `On, next ${dateWords(automation.next_at)}`
          : "On"
  const head = (
    <header
      className={cn(
        "flex min-h-14 shrink-0 items-center gap-1",
        phone ? "px-2 pt-[calc(var(--safe-top)+4px)]" : "border-b border-border px-4 py-1",
      )}
    >
      <BackButton
        to={run ? automation.name : (backTo ?? "Routines")}
        onClick={() => (run ? open(undefined) : actions.back())}
      />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[17px] leading-tight font-semibold">
          {run ? setOffWords(run) : automation.name}
        </h1>
        <p
          className={cn(
            "truncate text-[13px]",
            run?.state === "failed"
              ? "text-destructive-ink"
              : unfinished && !run
                ? "text-warning-ink"
                : "text-muted-foreground",
          )}
        >
          {line}
        </p>
      </div>
      {!phone && !run && <Move icon={PlayIcon} words="Try it" off={!ready} onClick={tryIt} />}
      {!phone && running && <Move icon={SquareIcon} words="Stop" onClick={stop} />}
      {!run && (
        <span className="inline-flex h-11 items-center px-3">
          <Switch
            aria-label="Turned on"
            checked={automation.on}
            disabled={!automation.on && !ready}
            onCheckedChange={(on) =>
              on ? setSheet("allow") : void Promise.resolve(actions.turn(false)).catch(() => {})
            }
          />
        </span>
      )}
      <MoreButton
        label="Automation options"
        onOpen={(button) => {
          menuFrom.current = button
          setSheet("menu")
        }}
      />
    </header>
  )

  /** A phone's foot: the map a tap away, and the one move to make. */
  const foot = phone && (
    <FootSlot>
      <div className="flex items-center justify-between">
        <FloatButton aria-label="See the map" onClick={() => setSheet("map")}>
          <MapIcon />
        </FloatButton>
        {!run ? (
          <PillButton
            size={48}
            dark
            disabled={!ready}
            // Solid, since the list runs under it.
            className={cn(!ready && "bg-muted text-muted-foreground")}
            onClick={tryIt}
          >
            <PlayIcon aria-hidden className="size-4" />
            Try it
          </PillButton>
        ) : running ? (
          <PillButton size={48} dark onClick={stop}>
            <SquareIcon aria-hidden className="size-4" />
            Stop
          </PillButton>
        ) : null}
        <span className="size-12" />
      </div>
    </FootSlot>
  )

  const list = (
    <AutomationList
      automation={shown}
      bots={bots}
      run={run}
      needs={needs}
      picked={picked}
      onPick={pick}
      onAdd={add}
      onRetry={tryIt}
      opened={opens.way}
    />
  )
  const map = (
    <AutomationMap
      automation={shown}
      bots={bots}
      needs={needs}
      run={run}
      picked={picked}
      onPick={pick}
      onAdd={run || phone ? undefined : add}
      onLink={run || phone ? undefined : link}
    />
  )

  const over = (
    <>
      {phone && detail && (
        <PageSheet
          title={detailTitle}
          sub={step ? subOf(shown, step, bots) : undefined}
          onClose={() => setPicked(undefined)}
        >
          {detail}
        </PageSheet>
      )}
      {sheet === "map" && phone && (
        <PageSheet title="Map" flush onClose={() => setSheet("")}>
          <div className="h-[62dvh]">{map}</div>
        </PageSheet>
      )}
      {adding && sheet !== "tools" && (
        <AddSheet
          after={after}
          code={tools?.code !== false}
          onClose={() => setAdding(null)}
          onPick={(kind) => (kind === "tool" ? setSheet("tools") : insert(kind))}
        />
      )}
      {sheet === "tools" && (
        <ToolPicker
          tools={tools}
          bots={bots}
          onPick={pickTool}
          onLoadTools={onLoadTools}
          onClose={() => {
            setAdding(null)
            setSheet("")
          }}
        />
      )}
      {(sheet === "allow" || sheet === "allow-try") && (
        <AllowSheet
          automation={automation}
          bots={bots}
          tryIt={sheet === "allow-try"}
          onAllow={() => allow(sheet === "allow-try")}
          onClose={() => setSheet("")}
        />
      )}
      {sheet === "menu" && (
        <OptionsMenu
          label="Automation options"
          title={automation.name}
          anchor={menuFrom}
          onClose={() => setSheet("")}
        >
          <SheetRow icon={HistoryIcon} title="Runs" onClick={() => setSheet("runs")} />
          <SheetRow icon={PencilIcon} title="Rename" onClick={() => setSheet("rename")} />
          <SheetRow
            icon={CopyIcon}
            title="Make a copy"
            onClick={() => {
              close()
              actions.copy()
            }}
          />
          <SheetRow icon={Trash2Icon} title="Delete" danger onClick={() => setSheet("delete")} />
        </OptionsMenu>
      )}
      {sheet === "runs" && (
        <Runs name={automation.name} runs={runs} onOpen={open} onClose={() => setSheet("")} />
      )}
      {sheet === "rename" && (
        <Rename
          name={automation.name}
          onSave={(name) => {
            actions.change({ ...automation, name })
            setSheet("")
          }}
          onClose={() => setSheet("")}
        />
      )}
      {onSettle && (
        <PageSheet title="Changed on another device" onClose={() => onSettle("later")}>
          <p className="text-muted-foreground">
            “{automation.name}” was changed somewhere else while you were editing it here. Only one of
            the two can stay.
          </p>
          <div className="flex gap-2">
            <PillButton size={44} className="flex-1" onClick={() => onSettle("theirs")}>
              Use the other one
            </PillButton>
            <PillButton size={44} className="flex-1" onClick={() => onSettle("mine")}>
              Keep mine
            </PillButton>
          </div>
        </PageSheet>
      )}
      {sheet === "delete" && (
        <PageSheet title={`Delete “${automation.name}”?`} onClose={() => setSheet("")}>
          <p className="text-muted-foreground">It stops running, and its runs go with it.</p>
          <div className="flex gap-2">
            <PillButton
              size={44}
              danger
              className="flex-1"
              onClick={() => {
                close()
                actions.remove()
              }}
            >
              Delete
            </PillButton>
            <PillButton size={44} className="flex-1" onClick={() => setSheet("")}>
              Keep it
            </PillButton>
          </div>
        </PageSheet>
      )}
      {toast && <Toast>{toast}</Toast>}
    </>
  )

  const body = phone ? (
    list
  ) : (
    <div className="flex min-h-0 flex-1">
      <aside
        aria-label={automation.name}
        className={cn(
          "shrink-0 overflow-y-auto border-r border-border pt-3",
          device === "tablet" ? "w-[400px]" : "w-[420px]",
        )}
      >
        {detail ? (
          <Pane
            title={detailTitle}
            onBack={
              <button
                type="button"
                aria-label="Close"
                onClick={() => setPicked(undefined)}
                className="inline-flex size-11 items-center justify-center rounded-full bg-muted hover:bg-accent"
              >
                <XIcon aria-hidden className="size-5" />
              </button>
            }
          >
            {detail}
          </Pane>
        ) : (
          list
        )}
      </aside>
      <div className="min-w-0 flex-1">{map}</div>
    </div>
  )

  return { head, body, foot: foot || undefined, over }
}

const RUN_MARK: Record<RunRow["state"], [LucideIcon | typeof WorkSpinner, string]> = {
  running: [WorkSpinner, "bg-muted"],
  done: [CheckIcon, "bg-success/12 text-success"],
  failed: [XIcon, "bg-destructive/12 text-destructive-ink"],
  stopped: [SquareIcon, "bg-muted text-muted-foreground"],
}

/** Its runs, newest first: what set each off, and how it stands. */
function Runs({
  name,
  runs,
  onOpen,
  onClose,
}: {
  name: string
  runs: RunRow[]
  onOpen: (id: string) => void
  onClose: () => void
}) {
  return (
    <PageSheet title="Runs" sub={name} onClose={onClose}>
      {runs.length === 0 && <p className="text-muted-foreground">It hasn’t run yet.</p>}
      <div className="flex flex-col">
        {runs.map((run) => {
          const [Icon, tone] = RUN_MARK[run.state]
          return (
            <SheetRow
              key={run.id}
              lead={
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-9 shrink-0 items-center justify-center rounded-full",
                    tone,
                  )}
                >
                  <Icon className="size-4" />
                </span>
              }
              title={setOffWords(run)}
              sub={`${stateWords(run)} · ${dateWords(run.started_at)}`}
              onClick={() => onOpen(run.id)}
            />
          )
        })}
      </div>
    </PageSheet>
  )
}

function Rename({
  name,
  onSave,
  onClose,
}: {
  name: string
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [words, setWords] = useState(name)
  return (
    <PageSheet
      title="Rename"
      onClose={onClose}
      foot={
        <PillButton wide dark disabled={!words.trim()} onClick={() => onSave(words.trim())}>
          Save
        </PillButton>
      }
    >
      <SheetField label="Name">
        <input className={INPUT} value={words} onChange={(e) => setWords(e.target.value)} />
      </SheetField>
    </PageSheet>
  )
}

/** The one move a run or an automation offers, words and icon. */
function Move({
  icon: Icon,
  words,
  off,
  onClick,
}: {
  icon: LucideIcon
  words: string
  off?: boolean
  onClick: () => void
}) {
  const icons = useDevice() === "tablet"
  return (
    <PillButton
      size={44}
      dark
      disabled={off}
      label={words}
      onClick={onClick}
      className={cn(icons && "w-11 px-0")}
    >
      <Icon aria-hidden className="size-4" />
      {!icons && words}
    </PillButton>
  )
}
