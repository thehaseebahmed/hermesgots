/**
 * Automations: a routine with more than one step, and the builder it is made in. The steps are a list
 * on every screen. A phone has the map a tap away, and a wider one keeps it beside the list.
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
  EXAMPLES,
  FIXES,
  PAST,
  RUNS,
  again,
  ended,
  insertStep,
  needOf,
  pointed,
  removeStep,
  standsAt,
  stepById,
  tried,
  whoLine,
  type Automation,
  type Path,
  type Run,
  type Step,
} from "./automation-data"
import { AutomationList } from "./automation-list"
import { StepTrail } from "./automation-marks"
import { AddSheet, Pane, StepForm, StepSaid, WhenForm } from "./automation-parts"
import { BOTS } from "./bots"
import { FloatButton } from "./float-button"
import { Toast } from "./hub"
import { MoreButton, OptionsMenu } from "./options-menu"
import {
  AskBox,
  BackButton,
  FootSlot,
  INPUT,
  PageFrame,
  PageSheet,
  PageTitle,
  PageTopBar,
  PillButton,
  SheetField,
  type Act,
} from "./page-frame"
import { useDevice } from "./responsive"
import { SheetRow } from "./sheets"
import { WorkSpinner } from "./work-marks"

export type AutomationsStart =
  | "start"
  | "blank"
  | "list"
  | "way"
  | "add"
  | "step"
  | "when"
  | "map"
  | "unfinished"
  | "going"
  | "waits"
  | "failed"
  | "done"
  | "said"
  | "runs"
  | "delete"

type Sheet = "" | "map" | "menu" | "runs" | "rename" | "delete"

/** The automation a moment opens on; nothing for the page before there is one. */
const madeAt = (start: AutomationsStart): Automation | null => {
  if (start === "start") return null
  if (start === "blank") return BLANK
  if (start !== "unfinished") return FIXES
  const { automation } = insertStep(FIXES, "review", "good", {
    kind: "script",
    title: "Run a script",
    words: "",
  })
  return automation
}

export function AutomationsScreen({ start = "list" }: { start?: AutomationsStart }) {
  const device = useDevice()
  const phone = device === "phone"
  const [automation, setAutomation] = useState(() => madeAt(start))
  const [run, setRun] = useState<Run | undefined>(
    start in RUNS ? RUNS[start as keyof typeof RUNS] : start === "said" ? RUNS.done : undefined,
  )
  const [picked, setPicked] = useState<string | undefined>(
    { step: "test", when: "when", said: "review" }[start as string],
  )
  const [adding, setAdding] = useState<{ from: string; path: string | null } | null>(
    start === "add" ? { from: "review", path: "good" } : null,
  )
  const [sheet, setSheet] = useState<Sheet>(
    start === "map" || start === "runs" || start === "delete" ? start : "",
  )
  const [on, setOn] = useState(start !== "blank" && start !== "unfinished")
  const menuFrom = useRef<HTMLElement | null>(null)
  const [ask, setAsk] = useState("")
  const [toast, setToast] = useState("")

  const add = useCallback((from: string, path: string | null) => setAdding({ from, path }), [])
  const pick = useCallback((id: string) => {
    setSheet("")
    setPicked(id)
  }, [])
  const link = useCallback(
    (from: string, to: string) =>
      setAutomation((a) => {
        if (!a) return a
        if (from === "when") return { ...a, first: to }
        const onward = stepById(a, from)?.paths.find((p) => !p.times)
        return {
          ...a,
          steps: a.steps.map((s) =>
            s.id === from
              ? { ...s, paths: s.paths.map((p) => (p === onward ? pointed(a, from, p, to) : p)) }
              : s,
          ),
        }
      }),
    [],
  )

  if (!automation)
    return (
      <PageFrame
        current="routines"
        bot={BOTS[0]}
        foot={
          <AskBox
            label="What should happen, and when?"
            value={ask}
            onChange={setAsk}
            onSend={() => {
              setAsk("")
              setToast("Hermes is setting it up")
            }}
          />
        }
        over={toast ? <Toast>{toast}</Toast> : undefined}
      >
        <Starting
          phone={phone}
          onStart={(a) => {
            setAutomation(a)
            setOn(a.steps.length > 0)
            if (!a.steps.length) setAdding({ from: "when", path: null })
          }}
        />
      </PageFrame>
    )

  const change = (id: string, more: Partial<Step>) =>
    setAutomation({
      ...automation,
      steps: automation.steps.map((s) => (s.id === id ? { ...s, ...more } : s)),
    })
  const open = (next: Run | undefined) => {
    setRun(next)
    setPicked(undefined)
    setSheet("")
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
    const go = () => open(again(run, at))
    if (sent.kind !== "bot") return [{ t: "Try again", dark: true, go }]
    const name = whoLine(sent)
    return [
      {
        t: `Talk to ${name}`,
        dark: true,
        go: () => setToast(`Opens ${name}’s chat, with the error in your message`),
      },
      { t: "Try again", go },
    ]
  })()
  const answer = (path: Path, words: string) => {
    if (run && at) open(ended(run, at, path, words))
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
        step={step}
        run={run.steps[step.id]}
        acts={acts}
        onAnswer={answer}
        onChat={() => setToast(`Opens ${whoLine(step)}’s chat for this step`)}
        onEdit={() => setRun(undefined)}
      />
    )
  ) : picked === "when" ? (
    <WhenForm automation={automation} onChange={(when) => setAutomation({ ...automation, when })} />
  ) : (
    step && (
      <StepForm
        key={step.id}
        automation={automation}
        step={step}
        onChange={(more) => change(step.id, more)}
        onRemove={() => {
          setAutomation(removeStep(automation, step.id))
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
        onClick={() => (run ? open(undefined) : setToast("Back to Routines"))}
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
      {!phone && !run && (
        <Move icon={PlayIcon} words="Try it" off={!ready} onClick={() => open(tried(automation))} />
      )}
      {!phone && is === "now" && (
        <Move icon={SquareIcon} words="Stop" onClick={() => open(undefined)} />
      )}
      {!run && (
        <span className="inline-flex h-11 items-center px-3">
          <Switch
            aria-label="Turned on"
            checked={on && ready}
            disabled={!ready}
            onCheckedChange={setOn}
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
            onClick={() => open(tried(automation))}
          >
            <PlayIcon aria-hidden className="size-4" />
            Try it
          </PillButton>
        ) : is === "now" ? (
          <PillButton size={48} dark onClick={() => open(undefined)}>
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
      run={run}
      picked={picked}
      acts={acts}
      onPick={pick}
      onAdd={add}
      onAnswer={answer}
      opened={start === "way" ? "read-unclear" : ""}
    />
  )
  const map = (
    <AutomationMap
      automation={automation}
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
          sub={step ? whoLine(step) : undefined}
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
            setAutomation(next.automation)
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
              open(undefined)
              setAutomation({ ...automation, id: "copy", name: `${automation.name}, copy` })
              setOn(false)
            }}
          />
          <SheetRow icon={Trash2Icon} title="Delete" danger onClick={() => setSheet("delete")} />
        </OptionsMenu>
      )}
      {sheet === "runs" && (
        <Runs automation={automation} onOpen={open} onClose={() => setSheet("")} />
      )}
      {sheet === "rename" && (
        <Rename
          name={automation.name}
          onSave={(name) => {
            setAutomation({ ...automation, name })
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
                open(undefined)
                setAutomation(null)
                setToast(`Deleted “${automation.name}”`)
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
    <PageFrame current="routines" bot={BOTS[0]} foot={foot || undefined} over={over}>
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
  onOpen,
  onClose,
}: {
  automation: Automation
  onOpen: (run: Run) => void
  onClose: () => void
}) {
  const past = automation.id === FIXES.id ? PAST : []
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

const BLANK: Automation = {
  id: "new",
  name: "New automation",
  host: "Home server",
  when: {
    kind: "hand",
    title: "Only when I say so",
    sub: "Try it, or ask a bot",
  },
  first: "",
  steps: [],
}

/** Nothing made yet: say it in the box, take one that works, or start with nothing. */
function Starting({ phone, onStart }: { phone: boolean; onStart: (a: Automation) => void }) {
  const title = <PageTitle title="New automation" sub="A routine with more than one step" />
  return (
    <div
      className={cn("flex flex-col gap-6", phone ? "px-4 pb-6" : "max-w-[720px] px-7 pt-7 pb-8")}
    >
      {phone ? <PageTopBar backTo="Routines">{title}</PageTopBar> : title}
      <section className="flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold">Start from one of these</h2>
        {EXAMPLES.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => onStart(a)}
            className="flex flex-col gap-3 rounded-3xl bg-card p-4 text-left ring-1 ring-border hover:bg-accent"
          >
            <span className="min-w-0">
              <span className="block truncate text-[17px] font-semibold">{a.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{a.when.title}</span>
            </span>
            <StepTrail automation={a} size={30} />
          </button>
        ))}
      </section>
      <PillButton size={44} className="self-start" onClick={() => onStart(BLANK)}>
        Start with nothing
      </PillButton>
    </div>
  )
}
