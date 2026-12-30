/**
 * Automations: a routine with more than one step, and the builder it is made in. This is the
 * Storybook wrapper: it feeds `AutomationView` the sample data and keeps what is changed.
 */
import { useState } from "react"

import type { Automation, Catalogue, Run } from "@/lib/automation-plan"
import { cn } from "@/lib/utils"
import { BLANK, CATALOGUE, PAST, RUNS, TRIAGE, UNFINISHED } from "./automation-data"
import { AutomationView, type AutomationActions, type AutomationOpens } from "./automation-view"
import { BOTS } from "./bots"
import { Toast } from "./hub"
import { PageFrame, PageTitle, PageTopBar, PillButton } from "./page-frame"
import { useDevice } from "./responsive"

export type AutomationsStart =
  | "start"
  | "blank"
  | "list"
  | "way"
  | "add"
  | "tools"
  | "step"
  | "input"
  | "ask"
  | "code"
  | "nocode"
  | "if"
  | "each"
  | "repeat"
  | "unfinished"
  | "when"
  | "allow"
  | "map"
  | "going"
  | "failed"
  | "done"
  | "said"
  | "loop"
  | "runs"
  | "both"
  | "delete"

/** The automation a moment opens on; nothing for the page before there is one. */
const madeAt = (start: AutomationsStart): Automation | null => {
  if (start === "start") return null
  if (start === "blank") return BLANK
  if (start === "unfinished") return UNFINISHED
  return start === "allow" ? { ...TRIAGE, on: false, next_at: null } : TRIAGE
}

const RUN_AT: Partial<Record<AutomationsStart, Run>> = {
  going: RUNS.going,
  failed: RUNS.failed,
  done: RUNS.done,
  said: RUNS.done,
  loop: RUNS.done,
}

const OPENS: Partial<Record<AutomationsStart, AutomationOpens>> = {
  way: { way: "each-each" },
  add: { adding: { from: "repeat", path: "done" } },
  tools: { adding: { from: "repeat", path: "done" }, sheet: "tools" },
  step: { picked: "list" },
  input: { picked: "label" },
  ask: { picked: "ask" },
  code: { picked: "count" },
  nocode: { picked: "count" },
  if: { picked: "any" },
  each: { picked: "each" },
  repeat: { picked: "repeat" },
  when: { picked: "when" },
  allow: { sheet: "allow" },
  map: { sheet: "map" },
  said: { picked: "list" },
  loop: { picked: "ask" },
  runs: { sheet: "runs" },
  delete: { sheet: "delete" },
}

/** The sample list after a server is read: an unread one answers, a failed one fails again. */
const read = (tools: Catalogue, bot: string, server: string): Catalogue => ({
  ...tools,
  bots: tools.bots.map((b) =>
    b.bot !== bot
      ? b
      : {
          ...b,
          groups: b.groups.map((g) =>
            g.server !== server || g.state !== "not_read"
              ? g
              : {
                  ...g,
                  state: "ready",
                  tools: [{ name: "create_ticket", description: "Open a ticket", schema: {} }],
                },
          ),
        },
  ),
})

/** A run begun by hand, at its first step. */
const tried = (automation: Automation): Run => ({
  id: "now",
  automation_id: automation.id,
  set_off: "hand",
  state: "running",
  started_at: Date.now(),
  ended_at: null,
  automation,
  steps: [
    {
      seq: 1,
      step_id: automation.first,
      round: 1,
      state: "running",
      result: null,
      cut: false,
      started_at: Date.now(),
      ended_at: null,
    },
  ],
})

export function AutomationsScreen({ start = "list" }: { start?: AutomationsStart }) {
  const phone = useDevice() === "phone"
  const [automation, setAutomation] = useState(() => madeAt(start))
  const [run, setRun] = useState(RUN_AT[start])
  const [tools, setTools] = useState<Catalogue>(() =>
    start === "nocode" ? { ...CATALOGUE, code: false } : CATALOGUE,
  )
  const [opens, setOpens] = useState(OPENS[start])
  const [toast, setToast] = useState("")
  const [both, setBoth] = useState(start === "both")

  if (!automation)
    return (
      <PageFrame current="routines" bot={BOTS[0]} over={toast ? <Toast>{toast}</Toast> : undefined}>
        <Starting
          phone={phone}
          onStart={() => {
            setOpens(undefined)
            setAutomation(BLANK)
          }}
        />
      </PageFrame>
    )

  const actions: AutomationActions = {
    change: setAutomation,
    turn: (on) => setAutomation((a) => a && { ...a, on, next_at: on ? TRIAGE.next_at : null }),
    tryIt: () => setRun(tried(automation)),
    stop: () => setRun(undefined),
    openRun: (id) => setRun(Object.values(RUNS).find((r) => r.id === id)),
    copy: () =>
      setAutomation({ ...automation, id: "copy", name: `${automation.name}, copy`, on: false }),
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
      tools={tools}
      run={run}
      runs={automation.id === TRIAGE.id ? PAST : []}
      actions={actions}
      onLoadTools={async (bot, server) => setTools((held) => read(held, bot, server))}
      onReadStep={async (entry) => entry.result}
      onSettle={both ? () => setBoth(false) : undefined}
      opens={opens}
      toast={toast}
    />
  )
}

/** Nothing made yet. */
function Starting({ phone, onStart }: { phone: boolean; onStart: () => void }) {
  const title = <PageTitle title="New automation" sub="A routine with more than one step" />
  return (
    <div
      className={cn("flex flex-col gap-6", phone ? "px-4 pb-6" : "max-w-[720px] px-7 pt-7 pb-8")}
    >
      {phone ? <PageTopBar backTo="Routines">{title}</PageTopBar> : title}
      <PillButton size={44} dark className="self-start" onClick={onStart}>
        Start with nothing
      </PillButton>
    </div>
  )
}
