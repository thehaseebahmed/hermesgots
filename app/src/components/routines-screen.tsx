/**
 * Routines, as its screen board draws it. The home leads with what keeps failing, then
 * what runs next, large, then the rest by when it runs; the box at its foot sets up a new routine in
 * plain words, with the form one tap away. A routine's page shows what it said last time, its runs,
 * when it runs next and what it does.
 */
import { CalendarClockIcon, PauseIcon, PencilIcon, PlayIcon, Trash2Icon } from "lucide-react"
import { useMemo, useRef, useState, type ReactNode } from "react"

import { failWords } from "@/lib/routine-plan"
import type { Row } from "@/chat-next/fold"
import { readOnlySnapshot } from "@/chat-next/read-only"
import { routineWhen } from "@/lib/routine-message"
import { cn } from "@/lib/utils"
import { BOTS, botById } from "./bots"
import { CoinFace } from "./coin-face"
import {
  AskBox,
  FootSlot,
  PageSheet,
  PageFrame,
  PageTitle,
  PageTopBar,
  PillButton,
  SectionHead,
} from "./page-frame"
import { useDevice } from "./responsive"
import { FaceStartBox } from "./face-start-box"
import { Skeleton } from "./skeleton"
import { RECENT } from "./lineup-seed"
import { Toast } from "./hub"
import { FormSheet, RoutinePage, type FormValues } from "./routine-pages"
import { AnswerBody, AnswerThreadLink, RunReadOnlyNote, RunThreadBody } from "./run-thread"
import { FailCard, NextHero, RoutineRow } from "./routine-parts"
import { OptionsMenu } from "./options-menu"
import { BarButton, SelectionBar, SelectionScope, useSelection } from "./selection"
import { SheetRow } from "./sheets"
import { ThreadBar } from "./thread-bar"
import {
  NOW,
  OTHERS_ROUTINES,
  PRESET_DEFAULT,
  PRESET_FIELD,
  ROUTINES,
  SKILLS,
  clockOf,
  dayLow,
  dayOf,
  inWords,
  kindOf,
  newRoutine,
  nextOf,
  presetOf,
  presetWords,
  runsOf,
  scheduleOf,
  stripOf,
  type Kind,
  type Preset,
  type Routine,
  type RoutineState,
} from "./routines-data"
import { EmptyState, FilterChips, GREEN_FILL, LeadParts, type Tone } from "./work-marks"

export type RoutinesStart =
  | "home"
  | "routine"
  | "failing"
  | "running"
  | "run"
  | "runreading"
  | "answer"
  | "answered"
  | "edit"
  | "new"
  | "delete"
  | "started"
  | "empty"
  | "loading"
  | "super"
  | "super-fan"
  | "select"

const OPEN: Partial<Record<RoutinesStart, string>> = {
  routine: "fares",
  failing: "backup",
  running: "papers",
  run: "fares",
  runreading: "fares",
  answer: "fares",
  answered: "fares",
  edit: "fares",
  delete: "fares",
}

type Sheet = "" | "run" | "answer" | "edit" | "new" | "delete" | "menu"

type Form = FormValues

const BLANK: Form = {
  name: "",
  prompt: "",
  preset: "weekdays",
  at: "08:00",
  deliver: "chats",
  skills: ["web-search"],
}

const CHIPS: { key: "all" | Kind; name: string }[] = [
  { key: "all", name: "All" },
  { key: "daily", name: "Daily" },
  { key: "weekly", name: "Weekly" },
  { key: "often", name: "Often" },
  { key: "other", name: "Other" },
]

const formOf = (r: Routine): Form => {
  const [preset, at] = presetOf(r)
  return {
    name: r.name,
    prompt: r.prompt,
    preset,
    at,
    deliver: r.deliver ?? "chats",
    skills: r.skills,
  }
}

/** What a filled-in form changes on a routine, with the schedule its When stands for; null if When can't be read. */
const fromForm = (f: Form): Partial<Routine> | null => {
  const schedule = scheduleOf(f.preset, f.at)
  if (!schedule) return null
  return {
    name: f.name.trim(),
    prompt: f.prompt.trim(),
    schedule,
    words: presetWords(f.preset, f.at),
    kind: kindOf(f.preset, schedule),
    skills: f.skills,
    deliver: f.deliver === "none" ? ("none" as const) : ("chats" as const),
  }
}

/** A plain-words ask, as the box reads it: a rough When, and the rest as the routine's name. */
function fromAsk(t: string): Routine {
  const low = t.toLowerCase()
  const [preset, at]: [Preset, string] = /weekday/.test(low)
    ? ["weekdays", "08:00"]
    : /hour/.test(low)
      ? ["hours", "1"]
      : /monday|week/.test(low)
        ? ["custom", "0 9 * * 1"]
        : ["daily", "09:00"]
  const schedule = scheduleOf(preset, at) ?? { at: 540 }
  const name = t.replace(/^(every|each)\s+\S+(\s+at\s+\S+)?,?\s*/i, "")
  return newRoutine({
    id: "",
    name: (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 44),
    schedule,
    words: preset === "custom" ? "Mondays at 09:00" : presetWords(preset, at),
    kind: kindOf(preset, schedule),
    prompt: t,
    state: "setting",
  })
}

/** The rows the board's run moment folds: the prompt, the routine's first call and its answer. */
function runRows(r: Routine): Row[] {
  const at = Math.floor(Date.now() / 1000) - 180
  const rows: Row[] = [{ id: 1, role: "user", content: r.prompt, timestamp: at }]
  if (r.tools.length) {
    const tool = r.tools[0]
    rows.push({
      id: 2,
      role: "assistant",
      content: "",
      timestamp: at + 1,
      tool_calls: [
        {
          id: "run-call",
          function: {
            name: "terminal",
            arguments: JSON.stringify({ command: `${tool.verb} ${tool.what}` }),
          },
        },
      ],
    })
    rows.push({ id: 3, role: "tool", tool_call_id: "run-call", content: "done", timestamp: at + 2 })
  }
  rows.push({ id: 4, role: "assistant", content: r.said, timestamp: at + 3 })
  return rows
}

export function RoutinesScreen({ start = "home" }: { start?: RoutinesStart }) {
  const device = useDevice()
  const phone = device === "phone"
  const superAgent = start === "super" || start === "super-fan"
  const [routines, setRoutines] = useState<Routine[]>(() =>
    start === "empty" || start === "loading"
      ? []
      : [
          ...ROUTINES,
          ...(superAgent ? OTHERS_ROUTINES : []),
          ...(start === "started"
            ? [{ ...fromAsk("Every weekday at 8, sum up my unread mail"), id: "n1" }]
            : []),
        ],
  )
  const loading = start === "loading"
  const empty = !loading && routines.length === 0
  const runLoading = start === "runreading"
  const [open, setOpen] = useState<string | null>(OPEN[start] ?? null)
  const menuFrom = useRef<HTMLElement | null>(null)
  const [sheet, setSheet] = useState<Sheet>(
    runLoading
      ? "run"
      : start === "answer" || start === "answered"
        ? "answer"
      : start === "run" || start === "edit" || start === "new" || start === "delete"
        ? start
        : "",
  )
  const [runIdx, setRunIdx] = useState(23)
  const [reply, setReply] = useState("")
  const [delivered] = useState(() => {
    const now = Date.now()
    const at = now - 25 * 60_000
    return { at, when: routineWhen(at, now) }
  })
  const [sending, setSending] = useState("")
  const [answered, setAnswered] = useState(start === "answered")
  const [ran, setRan] = useState<string[]>([])
  /** How many of each routine's next runs you said to skip. */
  const [skipped, setSkipped] = useState<Record<string, number>>({})
  const [chip, setChip] = useState<"all" | Kind>("all")
  const [toast, setToast] = useState("")
  const say = setToast

  const byId = (id: string) => routines.find((r) => r.id === id)
  const patch = (id: string, more: Partial<Routine>) =>
    setRoutines((all) => all.map((r) => (r.id === id ? { ...r, ...more } : r)))
  const setState = (id: string, state: RoutineState, more?: Partial<Routine>) =>
    patch(id, { ...more, state })
  const runs = (r: Routine) => runsOf(r, 80, ran.includes(r.id))
  const nextFor = (r: Routine) => nextOf(r.schedule, NOW, skipped[r.id] ?? 0)
  const unskip = (id: string) =>
    setSkipped((all) => {
      const next = { ...all }
      delete next[id]
      return next
    })
  const tag = (r: Routine) => (superAgent ? `${botById(r.who).name} · ` : "")
  const botName = (r: Routine) => botById(r.who).name

  const runNow = (r: Routine) => {
    setRan([...ran, r.id])
    setState(r.id, r.state === "paused" ? "paused" : "ok", { streak: 0 })
    say(`“${r.name}” ran. Its answer is in your inbox.`)
  }
  const pause = (r: Routine) => {
    setState(r.id, "paused")
    setSheet("")
    say(`Paused “${r.name}”. It won’t run until you resume it.`)
  }
  const resume = (r: Routine) => {
    setState(r.id, "ok")
    setSheet("")
    const n = nextFor(r)
    say(`Resumed. Next run ${dayLow(n)} at ${clockOf(n)}`)
  }
  const skip = (r: Routine) => {
    const k = skipped[r.id] ?? 0
    const shown = nextOf(r.schedule, NOW, k)
    const n = nextOf(r.schedule, NOW, k + 1)
    setSkipped({ ...skipped, [r.id]: k + 1 })
    say(`Skipped ${clockOf(shown)}. It runs next ${dayLow(n)} at ${clockOf(n)}.`)
  }
  const askFix = (r: Routine) =>
    say(`Opens a chat with ${botName(r)}, with the error already in your message`)

  const { visible, groups, runsBy } = useMemo(() => {
    const visible = routines.filter((r) => chip === "all" || r.kind === chip)
    const groups: Record<RoutineState, Routine[]> = {
      ok: [],
      fail: [],
      running: [],
      paused: [],
      setting: [],
    }
    for (const r of visible) groups[r.state].push(r)
    const runsBy: Record<string, ReturnType<typeof runsOf>> = {}
    for (const r of visible) runsBy[r.id] = runsOf(r, 80, ran.includes(r.id))
    return { visible, groups, runsBy }
  }, [routines, chip, ran])
  const upcoming = useMemo(
    () =>
      groups.ok
        .map((r) => ({ r, n: nextOf(r.schedule, NOW, skipped[r.id] ?? 0) }))
        .sort((a, b) => a.n - b.n || a.r.name.localeCompare(b.r.name)),
    [groups, skipped],
  )
  const fails = groups.fail
  const hero = upcoming[0]
  const rest = upcoming.slice(1)
  const today = rest.filter(({ n }) => n - (n % 1440) === NOW - (NOW % 1440))
  const later = rest.filter((x) => !today.includes(x))
  const homeRuns = (r: Routine) => runsBy[r.id] ?? runs(r)
  const sel = useSelection(
    undefined,
    true,
    start === "select" ? later.slice(0, 2).map(({ r }) => r.id) : [],
  )

  const lead: { t: string; tone?: Tone }[] = loading
    ? []
    : empty
      ? [{ t: "No routines yet" }]
      : !visible.length
        ? [{ t: "Nothing here with this filter" }]
        : [
            ...(fails.length
              ? [
                  {
                    t: `${fails.length} ${fails.length === 1 ? "needs you" : "need you"}`,
                    tone: "danger" as const,
                  },
                  { t: ". " },
                ]
              : [{ t: "All running fine. ", tone: "green" as const }]),
            ...(hero ? [{ t: `Next up: ${hero.r.name}.` }] : []),
          ]

  const title = (
    <PageTitle
      title="Routines"
      sub={<LeadParts parts={lead} />}
    />
  )

  const home = (
    <div className={cn("flex flex-col gap-6", phone ? "px-4 pb-6" : "px-7 pt-7 pb-8")}>
      {phone ? <PageTopBar>{title}</PageTopBar> : title}
      {loading && <Skeleton label="Reading routines…" />}
      {!empty && !loading && <FilterChips label="How often" items={CHIPS} value={chip} onChange={setChip} />}
      {empty && (
        <EmptyState icon={<CalendarClockIcon />} className="pt-16">
          Nothing runs on its own yet. Ask Hermes for a routine below, like a morning brief.
        </EmptyState>
      )}
      {fails.length > 0 && (
        <section aria-label="Needs you" className="flex flex-col gap-3">
          <SectionHead name="Needs you" dot="bg-destructive" tone="danger" count={fails.length} />
          <div className={cn("grid gap-3", device === "desktop" ? "grid-cols-2" : "grid-cols-1")}>
            {fails.map((r) => {
              const n = r.streak ?? 0
              const strip = stripOf(homeRuns(r), 12)
              const bad = strip.filter((x) => x === "fail").length
              const good = strip.filter((x) => x === "ok").length
              return (
                <FailCard
                  key={r.id}
                  name={r.name}
                  sched={tag(r) + r.words}
                  why={failWords(n)}
                  error={r.error}
                  strip={strip}
                  stripLabel={`Last ${good + bad} runs: ${good} succeeded, ${bad} failed`}
                  onOpen={() => setOpen(r.id)}
                  acts={[
                    { t: `Ask ${botName(r)} to fix it`, dark: true, go: () => askFix(r) },
                    { t: "Run again", label: `Run ${r.name} again`, go: () => runNow(r) },
                    { t: "Pause", label: `Pause ${r.name}`, go: () => pause(r) },
                  ]}
                />
              )
            })}
          </div>
        </section>
      )}
      {hero &&
        (() => {
          const rs = homeRuns(hero.r)
          const last = rs[rs.length - 1]
          return (
            <NextHero
              name={hero.r.name}
              day={dayOf(hero.n)}
              clock={clockOf(hero.n)}
              soon={inWords(hero.n)}
              sched={tag(hero.r) + hero.r.words}
              saidWhen={
                last
                  ? `What it said ${last.now ? "just now" : `${dayLow(last.t)} at ${clockOf(last.t)}`}`
                  : "It hasn’t run yet"
              }
              said={
                last ? hero.r.said : `Its first run is ${dayLow(hero.n)} at ${clockOf(hero.n)}.`
              }
              runs={rs.map((run) => (run.ok ? "ok" : "fail"))}
              onPick={(i) => {
                setOpen(hero.r.id)
                setRunIdx(i)
                setSheet("run")
              }}
              onOpen={() => setOpen(hero.r.id)}
              acts={[
                {
                  t: "Run now",
                  dark: true,
                  label: `Run ${hero.r.name} now`,
                  go: () => runNow(hero.r),
                },
                {
                  t: "Skip this run",
                  label: `Skip the ${clockOf(hero.n)} run`,
                  go: () => skip(hero.r),
                },
              ]}
            />
          )
        })()}
      <List
        name="Setting up"
        dot="bg-info"
        tone="info"
        rows={groups.setting}
        render={(r) => (
          <RoutineRow
            key={r.id}
            spin
            day="Setting up"
            name={r.name}
            fresh
            sub={`${botName(r)} is setting it up in a chat`}
            onOpen={() => say(`Opens the chat where ${botName(r)} is setting it up`)}
          />
        )}
      />
      <List
        name="Running now"
        dot={GREEN_FILL}
        tone="green"
        rows={groups.running}
        render={(r) => (
          <RoutineRow
            key={r.id}
            spin
            day="Running"
            name={r.name}
            sub={tag(r) + r.words}
            who={superAgent ? r.who : undefined}
            onOpen={() => setOpen(r.id)}
            pickKey={r.id}
          />
        )}
      />
      {[["Later today", today] as const, ["Coming up", later] as const].map(([name, rows]) => (
        <List
          key={name}
          name={name}
          dot="bg-foreground/70"
          rows={rows}
          render={({ r, n }) => {
            const rs = homeRuns(r)
            return (
              <RoutineRow
                key={r.id}
                clock={clockOf(n)}
                day={dayOf(n)}
                name={r.name}
                sub={tag(r) + r.words}
                who={superAgent ? r.who : undefined}
                fresh={r.fresh}
                strip={!phone && rs.length ? stripOf(rs, 8) : undefined}
                onOpen={() => setOpen(r.id)}
                pickKey={r.id}
              />
            )
          }}
        />
      ))}
      <List
        name="Paused"
        dot="bg-muted-foreground/50"
        rows={groups.paused}
        render={(r) => (
          <RoutineRow
            key={r.id}
            day="Paused"
            name={r.name}
            sub={tag(r) + r.words}
            faded
            who={superAgent ? r.who : undefined}
            onOpen={() => setOpen(r.id)}
            acts={[{ t: "Resume", label: `Resume ${r.name}`, go: () => resume(r) }]}
            pickKey={r.id}
          />
        )}
      />
    </div>
  )

  /** The page's Last time card: when it last ran, and what it said or why it stopped. */
  const lastOf = (x: Routine) => {
    const rs = runs(x)
    const last = rs[rs.length - 1]
    if (!last) {
      const n = nextFor(x)
      return {
        line: "It hasn’t run yet",
        ok: null,
        body: `Its first run is ${dayLow(n)} at ${clockOf(n)}. What it says will show here.`,
      }
    }
    return {
      line: `Last time · ${last.now ? "just now" : `${dayOf(last.t)} at ${clockOf(last.t)}`} · ${last.ok ? "Succeeded" : "Failed"}`,
      ok: last.ok,
      body: last.ok
        ? x.said
        : `This run stopped with an error before ${botName(x)} could finish. The last good run said: “${x.said}”`,
      onOpen: () => {
        setRunIdx(rs.length - 1)
        setSheet("run")
      },
    }
  }

  const r = open ? byId(open) : undefined
  const runSnap = useMemo(
    () => (r && sheet === "run" ? readOnlySnapshot(runRows(r)) : undefined),
    [r, sheet],
  )
  const over = (
    <>
      {(sheet === "new" || (sheet === "edit" && r)) && (
        <FormSheet
          key={sheet}
          editing={sheet === "edit"}
          bot={sheet === "edit" && r ? botName(r) : "Hermes"}
          made={sheet === "new" && superAgent ? "Hermes" : undefined}
          initial={sheet === "edit" && r ? formOf(r) : BLANK}
          skills={SKILLS}
          field={PRESET_FIELD}
          start={PRESET_DEFAULT}
          words={(f) => presetWords(f.preset, f.at)}
          onClose={() => setSheet("")}
          onSave={(form) => {
            if (!form.name.trim() || !form.prompt.trim()) {
              say("Give it a name and say what it does")
              return
            }
            const more = fromForm(form)
            if (!more) {
              say(`Hermes can’t read “${form.at}” as a schedule. Check it and save again.`)
              return
            }
            if (sheet === "edit" && r) {
              patch(r.id, more)
              unskip(r.id)
              say(`Saved “${more.name}”`)
            } else {
              setRoutines([
                ...routines,
                newRoutine({ ...more, id: `n${routines.length + 2}`, name: more.name ?? "" }),
              ])
              setOpen(null)
              setChip("all")
              say(`Made “${more.name}”`)
            }
            setSheet("")
          }}
        />
      )}
      {r && sheet === "delete" && (
        <PageSheet title={`Delete “${r.name}”?`} onClose={() => setSheet("")}>
          <p className="text-muted-foreground">
            It stops running, and its run history goes with it.
          </p>
          <div className="flex gap-2">
            <PillButton
              size={44}
              danger
              className="flex-1"
              onClick={() => {
                setRoutines(routines.filter((x) => x.id !== r.id))
                setOpen(null)
                setSheet("")
                say(`Deleted “${r.name}”`)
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
      {r && sheet === "menu" && (
        <OptionsMenu
          label="Routine options"
          title={r.name}
          anchor={menuFrom}
          onClose={() => setSheet("")}
        >
          <SheetRow icon={PencilIcon} title="Edit" onClick={() => setSheet("edit")} />
          {r.state === "paused" ? (
            <SheetRow icon={PlayIcon} title="Resume" onClick={() => resume(r)} />
          ) : (
            <SheetRow icon={PauseIcon} title="Pause" onClick={() => pause(r)} />
          )}
          <SheetRow icon={Trash2Icon} title="Delete" danger onClick={() => setSheet("delete")} />
        </OptionsMenu>
      )}
      {toast && <Toast>{toast}</Toast>}
    </>
  )

  const nFail = routines.filter((x) => x.state === "fail").length
  return (
    <PageFrame
      current="routines"
      bot={BOTS[0]}
      superAgent={superAgent}
      lines={{
        routines: nFail
          ? { line: `${nFail} failing`, tone: "danger" }
          : { line: "All fine", tone: "green" },
      }}
      foot={
        sheet === "answer" && r && answered ? (
          <AnswerThreadLink onOpen={() => say("Opens the thread")} />
        ) : sheet === "answer" && r ? (
          <AskBox
            className={phone ? "px-4 pt-0 pb-0" : "p-0"}
            label={`Reply to ${botName(r)}`}
            value={reply}
            onChange={setReply}
            onSend={() => {
              if (!reply.trim() || sending) return
              setSending(reply.trim())
              setReply("")
              window.setTimeout(() => {
                setSending("")
                setAnswered(true)
              }, 1200)
            }}
          />
        ) : sheet === "run" && r ? (
          <RunReadOnlyNote botName={botName(r)} />
        ) : r ? undefined : sel.selecting ? (
          <SelectionBar count={sel.picked.length} onDone={sel.clear}>
            <BarButton
              icon={PauseIcon}
              label="Pause"
              onClick={() => {
                sel.picked.forEach((id) => setState(id, "paused"))
                sel.clear()
              }}
            />
            <BarButton
              icon={Trash2Icon}
              label="Delete"
              danger
              onClick={() => {
                setRoutines((all) => all.filter((one) => !sel.picked.includes(one.id)))
                sel.clear()
              }}
            />
          </SelectionBar>
        ) : (
          <RoutineAsk
            superAgent={superAgent}
            onForm={() => setSheet("new")}
            fan={start === "super-fan"}
            onAsk={(t, bot = "Hermes") => {
              setRoutines([...routines, { ...fromAsk(t), id: `n${routines.length + 2}` }])
              setChip("all")
              say(`${bot} is setting it up`)
            }}
          />
        )
      }
      over={over}
    >
      {r && (sheet === "run" || sheet === "answer")
        ? (() => {
            const rs = runs(r)
            const run = rs[Math.max(0, Math.min(runIdx, rs.length - 1))]
            const line = run
              ? `${run.now ? "Just now" : `${dayOf(run.t)} at ${clockOf(run.t)}`} · ${run.ok ? "Succeeded" : "Failed"}`
              : undefined
            const bot = superAgent ? botById(r.who) : BOTS[0]
            return (
              <div className="flex flex-col">
                <div className="px-3 pt-2">
                  <ThreadBar
                    bot={bot}
                    phone={phone}
                    title={r.name}
                    line={sheet === "answer" ? delivered.when : line}
                    backTo={sheet === "answer" ? "Main chat" : "Routines"}
                    onBack={() => setSheet("")}
                  />
                </div>
                <div className={cn(phone ? "px-4 py-4" : "px-7 py-5")}>
                  {sheet === "answer" ? (
                    <AnswerBody
                      bot={bot}
                      name={r.name}
                      jobId={r.id}
                      text={r.said}
                      at={delivered.at}
                      sending={sending || undefined}
                      onShowRun={() => setSheet("run")}
                    />
                  ) : (
                    <RunThreadBody
                      bot={bot}
                      snap={runSnap}
                      prompt={r.prompt}
                      loading={runLoading}
                      failed={Boolean(run && !run.ok)}
                      error={r.error}
                    />
                  )}
                </div>
              </div>
            )
          })()
        : r ? (
        <RoutinePage
          name={r.name}
          sub={tag(r) + r.words}
          face={<CoinFace coin={superAgent ? botById(r.who) : BOTS[0]} size={phone ? 32 : 36} />}
          bot={botName(r)}
          standing={r.state === "setting" ? "ok" : r.state}
          why={failWords(r.streak ?? 0)}
          error={r.error}
          last={lastOf(r)}
          runs={runs(r).map((run) => ({
            day: dayOf(run.t),
            clock: run.now ? "Just now" : clockOf(run.t),
            ok: run.ok,
            dur: `${run.dur}s`,
          }))}
          next={(() => {
            const n = nextFor(r)
            return { clock: clockOf(n), day: dayOf(n), soon: inWords(n) }
          })()}
          skip={{
            skipped: skipped[r.id] ?? 0,
            onSkip: () => skip(r),
            onUnskip: () => {
              unskip(r.id)
              say(
                (skipped[r.id] ?? 0) > 1
                  ? "The skipped runs are back on"
                  : "The skipped run is back on",
              )
            },
          }}
          prompt={r.prompt}
          when={r.words}
          landing={r.deliver === "none" ? { to: "none" } : { to: "chats" }}
          skills={r.skills}
          onBack={() => setOpen(null)}
          onRunNow={() => (r.state === "running" ? say("It’s running now") : runNow(r))}
          onMenu={(button) => {
            menuFrom.current = button
            setSheet((s) => (s === "menu" ? "" : "menu"))
          }}
          onEdit={() => setSheet("edit")}
          onOpenRun={(i) => {
            setRunIdx(i)
            setSheet("run")
          }}
          onAskFix={() => askFix(r)}
          onResume={() => resume(r)}
        />
      ) : (
        <SelectionScope value={sel}>{home}</SelectionScope>
      )}
    </PageFrame>
  )
}

/** The box at the home's foot: say what and when in plain words, or open the form. Its words stay here. */
function RoutineAsk({
  superAgent,
  fan,
  onAsk,
  onForm,
}: {
  superAgent: boolean
  /** The story opens with the other bots fanned out. */
  fan: boolean
  onAsk: (t: string, bot?: string) => void
  onForm: () => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const [text, setText] = useState("")
  const form = (
    <PillButton size={38} onClick={onForm}>
      {phone ? "Form" : "Set it up yourself"}
    </PillButton>
  )
  if (superAgent)
    return (
      <FootSlot>
        <FaceStartBox
          className="px-0"
          value=""
          bots={RECENT}
          picked={RECENT[0]}
          wordsOnly
          tail={form}
          placeholder={() => "What, and when?"}
          onSent={(words, bot) => onAsk(words, bot.name)}
          start={fan ? { typed: "Every weekday at 8, sum up my unread mail", fan: "send" } : {}}
        />
      </FootSlot>
    )
  return (
    <AskBox
      label={phone ? "What, and when?" : "Every weekday at 8, sum up my unread mail"}
      value={text}
      onChange={setText}
      after={form}
      onSend={() => {
        onAsk(text.trim())
        setText("")
      }}
    />
  )
}

function List<T>({
  name,
  dot,
  tone,
  rows,
  render,
}: {
  name: string
  dot: string
  tone?: Tone
  rows: T[]
  render: (row: T) => ReactNode
}) {
  if (!rows.length) return null
  return (
    <section aria-label={name} className="flex flex-col gap-1">
      <SectionHead name={name} dot={dot} tone={tone} count={rows.length} />
      <div className="flex flex-col divide-y divide-border">{rows.map(render)}</div>
    </section>
  )
}
