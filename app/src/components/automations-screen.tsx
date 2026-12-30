/**
 * Automations: a routine with more than one step, and the builder it is made in. The steps are a list
 * on every screen. A phone has the map a tap away, and a wider one keeps it beside the list.
 */
import { useState } from "react"

import { cn } from "@/lib/utils"
import {
  EXAMPLES,
  FIXES,
  PAST,
  RUNS,
  again,
  ended,
  insertStep,
  standsAt,
  tried,
  type Automation,
  type Run,
} from "./automation-data"
import { StepTrail } from "./automation-marks"
import { AutomationView, type AutomationActions, type AutomationOpens } from "./automation-view"
import { BOTS } from "./bots"
import { Toast } from "./hub"
import { AskBox, PageFrame, PageTitle, PageTopBar, PillButton } from "./page-frame"
import { useDevice } from "./responsive"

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

const OPENS: Partial<Record<AutomationsStart, AutomationOpens>> = {
  step: { picked: "test" },
  when: { picked: "when" },
  said: { picked: "review" },
  add: { adding: { from: "review", path: "good" } },
  way: { way: "read-unclear" },
  map: { sheet: "map" },
  runs: { sheet: "runs" },
  delete: { sheet: "delete" },
}

export function AutomationsScreen({ start = "list" }: { start?: AutomationsStart }) {
  const phone = useDevice() === "phone"
  const [automation, setAutomation] = useState(() => madeAt(start))
  const [run, setRun] = useState<Run | undefined>(
    start in RUNS ? RUNS[start as keyof typeof RUNS] : start === "said" ? RUNS.done : undefined,
  )
  const [on, setOn] = useState(start !== "blank" && start !== "unfinished")
  const [opens, setOpens] = useState(OPENS[start])
  const [ask, setAsk] = useState("")
  const [toast, setToast] = useState("")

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
            setOpens(a.steps.length ? undefined : { adding: { from: "when", path: null } })
          }}
        />
      </PageFrame>
    )

  const at = run && standsAt(automation, run)
  const actions: AutomationActions = {
    change: setAutomation,
    turn: setOn,
    openRun: setRun,
    tryIt: () => setRun(tried(automation)),
    stop: () => setRun(undefined),
    answer: (path, words) => {
      if (run && at) setRun(ended(run, at, path, words))
    },
    retry: () => {
      if (run && at) setRun(again(run, at))
    },
    openChat: (name, about) =>
      setToast(
        about === "error"
          ? `Opens ${name}’s chat, with the error in your message`
          : `Opens ${name}’s chat for this step`,
      ),
    copy: () => {
      setRun(undefined)
      setAutomation({ ...automation, id: "copy", name: `${automation.name}, copy` })
      setOn(false)
    },
    remove: () => {
      setRun(undefined)
      setOpens(undefined)
      setAutomation(null)
      setToast(`Deleted “${automation.name}”`)
    },
    back: () => setToast("Back to Routines"),
  }

  return (
    <AutomationView
      automation={automation}
      bot={BOTS[0]}
      bots={BOTS}
      others={EXAMPLES}
      on={on}
      run={run}
      past={automation.id === FIXES.id ? PAST : []}
      actions={actions}
      opens={opens}
      toast={toast}
    />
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
            <StepTrail automation={a} bots={BOTS} size={30} />
          </button>
        ))}
      </section>
      <PillButton size={44} className="self-start" onClick={() => onStart(BLANK)}>
        Start with nothing
      </PillButton>
    </div>
  )
}
