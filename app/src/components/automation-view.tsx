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
  UserIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { useCallback, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { Switch } from "@/components/ui/switch"
import { AutomationMap } from "./automation-canvas"
import {
  insertStep,
  needOf,
  pointed,
  removeStep,
  standsAt,
  stepById,
  whoLine,
  type Automation,
  type Path,
  type Run,
  type Step,
} from "./automation-data"
import { AutomationList } from "./automation-list"
import { AddSheet, Pane, StepForm, StepSaid, WhenForm } from "./automation-parts"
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
  type Act,
} from "./page-frame"
import { useDevice } from "./responsive"
import { SheetRow } from "./sheets"
import { WorkSpinner } from "./work-marks"

export interface PastRun {
  run: Run
  at: string
}

export interface AutomationActions {
  change: (next: Automation) => void
  turn: (on: boolean) => void
  /** Opens a run, or with nothing, leaves the one that is open. */
  openRun: (run: Run | undefined) => void
  tryIt: () => void
  stop: () => void
  answer: (path: Path, words: string) => void
  retry: () => void
  openChat: (name: string, about: "error" | "step") => void
  copy: () => void
  remove: () => void
  back: () => void
}

/** What is open when the view first draws. */
export interface AutomationOpens {
  picked?: string
  adding?: { from: string; path: string | null }
  sheet?: "map" | "runs" | "delete"
  /** The side path that stands open. */
  way?: string
}

export interface AutomationViewProps {
  automation: Automation
  /** The bot whose Places the frame shows. */
  bot: Bot
  bots: Bot[]
  others: Automation[]
  on: boolean
  run?: Run
  past: PastRun[]
  actions: AutomationActions
  opens?: AutomationOpens
  toast?: string
}

type Sheet = "" | "map" | "menu" | "runs" | "rename" | "delete"

export function AutomationView({
  automation,
  bot,
  bots,
  others,
  on,
  run,
  past,
  actions,
  opens = {},
  toast,
}: AutomationViewProps) {
  const device = useDevice()
  const phone = device === "phone"
  const [picked, setPicked] = useState<string | undefined>(opens.picked)
  const [adding, setAdding] = useState(opens.adding ?? null)
  const [sheet, setSheet] = useState<Sheet>(opens.sheet ?? "")
  const menuFrom = useRef<HTMLElement | null>(null)

  const add = useCallback((from: string, path: string | null) => setAdding({ from, path }), [])
  const pick = useCallback((id: string) => {
    setSheet("")
    setPicked(id)
  }, [])
  const link = (from: string, to: string) => {
    if (from === "when") return actions.change({ ...automation, first: to })
    const onward = stepById(automation, from)?.paths.find((p) => !p.times)
    actions.change({
      ...automation,
      steps: automation.steps.map((s) =>
        s.id === from
          ? {
              ...s,
              paths: s.paths.map((p) => (p === onward ? pointed(automation, from, p, to) : p)),
            }
          : s,
      ),
    })
  }

  const change = (id: string, more: Partial<Step>) =>
    actions.change({
      ...automation,
      steps: automation.steps.map((s) => (s.id === id ? { ...s, ...more } : s)),
    })
  const close = () => {
    setPicked(undefined)
    setSheet("")
  }
  const open = (next: Run | undefined) => {
    close()
    actions.openRun(next)
  }
  const tryIt = () => {
    close()
    actions.tryIt()
  }
  const stop = () => {
    close()
    actions.stop()
  }
  const at = run && standsAt(automation, run)
  const is = at && run?.steps[at.id].is
  const step = picked ? stepById(automation, picked) : undefined
  const needs = automation.steps.filter(needOf).length
  const ready = automation.steps.length > 0 && !needs

  /** What a stopped step offers: the bot that was sent the work, and another go. */
  const acts: Act[] = (() => {
    if (!at || is !== "failed" || !run) return []
    const sent = stepById(automation, at.paths.find((p) => p.times)?.to ?? null) ?? at
    const go = () => {
      close()
      actions.retry()
    }
    if (sent.kind !== "bot") return [{ t: "Try again", dark: true, go }]
    const name = whoLine(sent, bots)
    return [
      {
        t: `Talk to ${name}`,
        dark: true,
        go: () => actions.openChat(name, "error"),
      },
      { t: "Try again", go },
    ]
  })()
  const answer = (path: Path, words: string) => {
    close()
    actions.answer(path, words)
  }

  const after = (() => {
    if (!adding) return ""
    const from = stepById(automation, adding.from)
    const path = from?.paths.find((p) => p.id === adding.path)
    return `After ${from?.title ?? automation.when.title}${path?.name ? `: ${path.name}` : ""}`
  })()

  /** What a tapped step opens: its settings, or in a run, what it said. */
  const detail = run ? (
    step && (
      <StepSaid
        automation={automation}
        bots={bots}
        step={step}
        run={run.steps[step.id]}
        acts={acts}
        onAnswer={answer}
        onChat={() => actions.openChat(whoLine(step, bots), "step")}
        onEdit={() => actions.openRun(undefined)}
      />
    )
  ) : picked === "when" ? (
    <WhenForm
      automation={automation}
      others={others}
      onChange={(when) => actions.change({ ...automation, when })}
    />
  ) : (
    step && (
      <StepForm
        key={step.id}
        automation={automation}
        bots={bots}
        step={step}
        onChange={(more) => change(step.id, more)}
        onRemove={() => {
          actions.change(removeStep(automation, step.id))
          setPicked(undefined)
        }}
      />
    )
  )
  const detailTitle = step?.title ?? "What starts it"

  const line = run
    ? run.line
    : needs
      ? `${needs === 1 ? "1 step isn’t" : `${needs} steps aren’t`} finished`
      : `${on ? "On" : "Off"}, on ${automation.host}`
  const head = (
    <header
      className={cn(
        "flex min-h-14 shrink-0 items-center gap-1",
        phone ? "px-2 pt-[calc(var(--safe-top)+4px)]" : "border-b border-border px-4 py-1",
      )}
    >
      <BackButton
        to={run ? automation.name : "Routines"}
        onClick={() => (run ? open(undefined) : actions.back())}
      />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[17px] leading-tight font-semibold">
          {run ? run.about : automation.name}
        </h1>
        <p
          className={cn(
            "truncate text-[13px]",
            is === "failed"
              ? "text-destructive-ink"
              : is === "waits"
                ? "text-info"
                : needs && !run
                  ? "text-warning-ink"
                  : "text-muted-foreground",
          )}
        >
          {line}
        </p>
      </div>
      {!phone && !run && <Move icon={PlayIcon} words="Try it" off={!ready} onClick={tryIt} />}
      {!phone && is === "now" && <Move icon={SquareIcon} words="Stop" onClick={stop} />}
      {!run && (
        <span className="inline-flex h-11 items-center px-3">
          <Switch
            aria-label="Turned on"
            checked={on && ready}
            disabled={!ready}
            onCheckedChange={actions.turn}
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
        ) : is === "now" ? (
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
      automation={automation}
      bots={bots}
      run={run}
      picked={picked}
      acts={acts}
      onPick={pick}
      onAdd={add}
      onAnswer={answer}
      opened={opens.way}
    />
  )
  const map = (
    <AutomationMap
      automation={automation}
      bots={bots}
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
          sub={step ? whoLine(step, bots) : undefined}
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
      {adding && (
        <AddSheet
          after={after}
          onClose={() => setAdding(null)}
          onPick={(made) => {
            const next = insertStep(automation, adding.from, adding.path, made)
            actions.change(next.automation)
            setAdding(null)
            setPicked(next.id)
          }}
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
        <Runs automation={automation} past={past} onOpen={open} onClose={() => setSheet("")} />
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

  return (
    <PageFrame current="routines" bot={bot} foot={foot || undefined} over={over}>
      {phone ? (
        <div className="flex flex-col">
          <div className="sticky top-0 z-10 bg-background">{head}</div>
          {list}
        </div>
      ) : (
        <div className="flex h-full flex-col">
          {head}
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
        </div>
      )}
    </PageFrame>
  )
}

const RUN_MARK: Record<"failed" | "waits" | "done", [LucideIcon, string]> = {
  failed: [XIcon, "bg-destructive/12 text-destructive-ink"],
  waits: [UserIcon, "bg-info/12 text-info"],
  done: [CheckIcon, "bg-success/12 text-success"],
}

/** Its runs, newest first: what set each off, and how it stands. */
function Runs({
  automation,
  past,
  onOpen,
  onClose,
}: {
  automation: Automation
  past: PastRun[]
  onOpen: (run: Run) => void
  onClose: () => void
}) {
  return (
    <PageSheet title="Runs" sub={automation.name} onClose={onClose}>
      {past.length === 0 && <p className="text-muted-foreground">It hasn’t run yet.</p>}
      <div className="flex flex-col">
        {past.map(({ run, at }) => {
          const stood = standsAt(automation, run)
          const is = stood ? run.steps[stood.id].is : "done"
          const [Icon, tone] = is === "now" ? [WorkSpinner, "bg-muted"] : RUN_MARK[is]
          return (
            <SheetRow
              key={at}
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
              title={run.about}
              sub={`${run.line} · ${at}`}
              onClick={() => onOpen(run)}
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
