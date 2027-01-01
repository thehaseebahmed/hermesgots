/**
 * Code, as its screen board draws it. The home sorts Hermes's coding sessions into what
 * needs you, what's working, what's ready and what's resting, and the box at its foot starts
 * a new one in a project. Opening a session shows its thread, with the work beside it on a wide
 * screen and behind the header pill on a phone; when it waits on you, the wait takes the box's place.
 */
import {
  ArchiveIcon,
  CheckCheckIcon,
  CodeXmlIcon,
  EllipsisIcon,
  MapIcon,
  MessageCircleQuestionIcon,
  PlusIcon,
  ShieldAlertIcon,
  SquareIcon,
} from "lucide-react"
import { useRef, useState, type ReactNode, type RefObject } from "react"

import { DONE_FIRST, DONE_PAGE, sessionProgress, type FileChange } from "@/lib/session-work"
import type { PullRequest } from "@/lib/project-board"
import { cn } from "@/lib/utils"
import { BOTS } from "./bots"
import { CoinFace } from "./coin-face"
import {
  AskBox,
  BackButton,
  PageSheet,
  PageFrame,
  FootSlot,
  PageTitle,
  PageTopBar,
  SectionHead,
  SendButton,
} from "./page-frame"
import { ChangeSheet } from "./change-sheet"
import {
  CODE_PROJECTS,
  CODE_REPOS,
  EDITS,
  RESOLVED_THIS_WEEK,
  SESSIONS,
  isWaiting,
  makeSession,
  type Session,
  type SessionState,
} from "./code-data"
import { ModeBadge } from "./mode-badge"
import { StartEmpty } from "./start-empty"
import { useThreadStart } from "./thread-start"
import { Hub } from "./hub"
import { BarButton, SelectionBar, SelectionScope, useSelection } from "./selection"
import { OptionsMenu } from "./options-menu"
import { ThreadMenuRows } from "./threads-screen"
import { CodeArchiveConfirm } from "./code-archive-confirm"
import {
  NeedCard,
  PlanCard,
  PrPill,
  SessionRow,
  SlotCard,
  ToolLine,
  WorkAside,
  WorkList,
  WorkingCard,
  type Act,
} from "./code-parts"
import { PromptForm } from "./composer"
import { useDevice } from "./responsive"
import { ProgressRing, progressLineClass, StartBack } from "./thread-bar"
import { SubAgentChat, SubAgentPane } from "@/screens/sub-agent-sheet"
import { codeLine, subagentWords, type WorkListHelper } from "@/lib/session-work"
import { Toast } from "./hub"
import {
  EmptyState,
  FilterChips,
  GREEN_FILL,
  LeadParts,
  type Tone,
} from "./work-marks"

export type CodeStart =
  | "home"
  | "new"
  | "repos"
  | "session"
  | "agent"
  | "plan"
  | "approval"
  | "question"
  | "ready"
  | "work"
  | "file"
  | "session-menu"
  | "archive"
  | "started"
  | "empty"
  | "super"
  | "select"

const OPEN: Partial<Record<CodeStart, string>> = {
  session: "storybook",
  agent: "storybook",
  plan: "drawer",
  approval: "sync",
  question: "faces",
  ready: "roster",
  work: "storybook",
  file: "storybook",
  "session-menu": "roster",
  archive: "roster",
}

interface Said {
  me?: boolean
  t: string
}

export function CodeScreen({ start = "home" }: { start?: CodeStart }) {
  const device = useDevice()
  const phone = device === "phone"
  const superAgent = start === "super"
  const [open, setOpen] = useState<string | null>(OPEN[start] ?? null)
  const [sessions, setSessions] = useState<Session[]>(() =>
    start === "empty"
      ? []
      : start === "started"
        ? [makeSession("n1", "Add a widget for the home screen", "Gots app"), ...SESSIONS]
        : SESSIONS,
  )
  const [fresh, setFresh] = useState<string[]>(start === "started" ? ["n1"] : [])
  const [extra, setExtra] = useState<Record<string, Said[]>>({})
  const [chip, setChip] = useState("all")
  const [sheet, setSheet] = useState<"" | "work" | "file">(
    start === "agent" ? "work" : start === "work" || start === "file" ? start : "",
  )
  const [menu, setMenu] = useState(start === "session-menu")
  const [archiving, setArchiving] = useState(start === "archive")
  const menuAnchor = useRef<HTMLButtonElement>(null)
  const [file, setFile] = useState(start === "file" ? ".storybook/preview.ts" : "")
  const [helper, setHelper] = useState<WorkListHelper | undefined>(
    start === "agent" ? { id: "sub-1", goal: "Read the diff", state: "running" } : undefined,
  )
  const openFile = (path: string) => {
    setFile(path)
    if (phone) setSheet("file")
  }
  const [done, setDone] = useState(RESOLVED_THIS_WEEK)
  const [doneShown, setDoneShown] = useState(DONE_FIRST)
  const [startIdx, setStartIdx] = useState(0)
  const [reposOff, setReposOff] = useState<Record<string, string[]>>({})
  const [text, setText] = useState("")
  const [toast, setToast] = useState("")

  const say = setToast
  const set = (id: string, state: SessionState, more?: Partial<Session>) =>
    setSessions((all) => all.map((s) => (s.id === id ? { ...s, ...more, state } : s)))
  const resolve = (id: string) => {
    const gone = sessions.find((s) => s.id === id)
    if (gone) setDone([{ id: gone.id, title: gone.title, project: gone.project, branch: gone.branch }, ...done])
    setSessions((all) => all.filter((s) => s.id !== id))
  }
  const add = (id: string, m: Said) => setExtra({ ...extra, [id]: [...(extra[id] ?? []), m] })
  const carryOn = (id: string, words: string, msg?: string) => {
    if (msg) add(id, { me: true, t: msg })
    set(id, "working")
    say(words)
  }
  const approve = (id: string, how: "once" | "session" | "always" | "deny") =>
    carryOn(
      id,
      how === "deny"
        ? "Denied. Hermes looks for another way."
        : how === "once"
          ? "Allowed once. Hermes carries on."
          : how === "session"
            ? "Allowed for this session"
            : "Always allowed in this project",
    )
  const answer = (id: string, a: string) => carryOn(id, `Answered “${a}”. Hermes carries on.`, a)
  const github = (n: number) => say(`Opens #${n} on GitHub`)
  const go = (id: string) => {
    setOpen(id)
    setSheet("")
    setText("")
  }

  const empty = sessions.length === 0
  const visible = sessions.filter((s) => chip === "all" || s.project === chip)
  const by = (k: SessionState) => visible.filter((s) => s.state === k)
  const needs = visible.filter((s) => isWaiting(s.state))
  const working = by("working")
  const ready = by("ready")
  const resting = by("resting")
  const sel = useSelection(
    undefined,
    true,
    start === "select" ? needs.slice(0, 2).map((x) => x.id) : [],
  )
  const project = CODE_PROJECTS[startIdx % CODE_PROJECTS.length]
  const blank = start === "new" || start === "repos"
  const repos = CODE_REPOS[project] ?? []
  const off = reposOff[project] ?? []
  const chosenRepos = repos.map((one) => one.path).filter((one) => !off.includes(one))
  const toggleRepo = (path: string) =>
    setReposOff((all) => {
      const mine = all[project] ?? []
      return {
        ...all,
        [project]: mine.includes(path) ? mine.filter((one) => one !== path) : [...mine, path],
      }
    })

  const needActs = (s: Session): Act[] =>
    s.state === "approval"
      ? [
          { t: "Allow once", dark: true, go: () => approve(s.id, "once") },
          { t: "Always", label: "Always allow this command", go: () => approve(s.id, "always") },
          { t: "Deny", go: () => approve(s.id, "deny") },
        ]
      : s.state === "plan"
        ? [{ t: "Read the plan", dark: true, go: () => go(s.id) }]
        : [
            ...(s.options ?? []).map((o) => ({
              t: o,
              label: `Answer ${o}`,
              go: () => answer(s.id, o),
            })),
            { t: "Open", label: `Open ${s.title}`, go: () => go(s.id) },
          ]

  const title = (
    <PageTitle
      title="Code"
      sub={
        <LeadParts
          parts={
            empty
              ? [{ t: "No sessions yet" }]
              : [
                  {
                    t: `${needs.length} ${needs.length === 1 ? "needs you" : "need you"}`,
                    tone: needs.length ? "info" : undefined,
                  },
                  { t: ", " },
                  { t: `${working.length} working`, tone: "green" },
                  { t: ` and ${ready.length} ready` },
                ]
          }
        />
      }
    />
  )

  const home = (
    <div className={cn("flex flex-col gap-6", phone ? "px-4 pb-6" : "px-7 pt-7 pb-8")}>
      {phone ? <PageTopBar>{title}</PageTopBar> : title}
      {!empty && (
        <FilterChips
          label="Which project"
          value={chip}
          onChange={setChip}
          items={[{ key: "all", name: "All" }, ...CODE_PROJECTS.map((p) => ({ key: p, name: p }))]}
        />
      )}
      {empty ? (
        <EmptyState icon={<CodeXmlIcon />} className="pt-16">
          Nothing is being built. Ask Hermes for a change below, and it works on its own branch in
          your project.
        </EmptyState>
      ) : (
        <>
          <Band name="Needs you" dot="bg-info" tone="info" count={needs.length}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {needs.map((s) => (
                <NeedCard
                  key={s.id}
                  session={s}
                  face={superAgent}
                  acts={needActs(s)}
                  onOpen={() => go(s.id)}
                  pickKey={s.id}
                />
              ))}
            </div>
          </Band>
          <Band name="Working" dot={GREEN_FILL} tone="green" count={working.length}>
            <div className="flex flex-col">
              {working.map((s) => (
                <WorkingCard
                  key={s.id}
                  session={s}
                  face={superAgent}
                  fresh={fresh.includes(s.id)}
                  onOpen={() => go(s.id)}
                  pickKey={s.id}
                />
              ))}
            </div>
          </Band>
          <Band name="Ready" dot={GREEN_FILL} tone="green" count={ready.length}>
            {ready.map((s) => (
              <SessionRow
                key={s.id}
                ready
                title={s.title}
                sub={codeLine(s.project, s.branch)}
                onOpen={() => go(s.id)}
                pickKey={s.id}
                acts={[
                  {
                    t: "GitHub",
                    label: `Open #${s.pr?.n} on GitHub`,
                    go: () => github(s.pr?.n ?? 0),
                  },
                ]}
              />
            ))}
          </Band>
          <Band name="Idle" dot="bg-muted-foreground/60" count={resting.length}>
            <div className="flex flex-col divide-y divide-border">
              {resting.map((s) => (
                <SessionRow
                  key={s.id}
                  title={s.title}
                  sub={codeLine(s.project, s.branch)}
                  onOpen={() => go(s.id)}
                  pickKey={s.id}
                />
              ))}
            </div>
          </Band>
          <Band name="Done" dot="bg-muted-foreground/60" count={done.length}>
            <div className="flex flex-col divide-y divide-border">
              {done.slice(0, doneShown).map((d) => (
                <SessionRow
                  key={d.id}
                  title={d.title}
                  sub={codeLine(d.project, d.branch)}
                  onOpen={() => say(`Opens ${d.title}`)}
                  pickKey={d.id}
                />
              ))}
            </div>
            {done.length > doneShown && doneShown === DONE_FIRST && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setDoneShown((shown) => shown + DONE_PAGE)}
                  className="h-11 rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
                >
                  {done.length - doneShown} more resolved this week
                </button>
              </div>
            )}
          </Band>
        </>
      )}
    </div>
  )

  const s = sessions.find((x) => x.id === open)
  const page = s && (
    <SessionPage
      session={s}
      superAgent={superAgent}
      extra={extra[s.id] ?? []}
      onBack={() => setOpen(null)}
      menuAnchor={menuAnchor}
      onMenu={() => setMenu(true)}
      onWork={() => setSheet("work")}
      onFile={openFile}
      onGithub={github}
      onSay={say}
      onHelper={setHelper}
      helper={helper}
      onBackHelper={() => setHelper(undefined)}
      file={file}
      onCloseFile={() => setFile("")}
    />
  )

  const starter = useThreadStart({
    botName: "Hermes",
    fixedCode: true,
    start,
    onActivate: blank ? undefined : () => say("Opens the new code session screen"),
    autoFocus: start === "new",
    tell: say,
    onNew: () => undefined, onStartWith: () => say("Starts a voice session"),
    code: {
      projects: CODE_PROJECTS.map((name) => ({ id: name, name })),
      project: { id: project, name: project },
      onProject: (picked) => {
        setStartIdx(CODE_PROJECTS.indexOf(picked.name))
      },
      repos: { list: repos, selected: chosenRepos, onToggle: toggleRepo },
      onStart: (words) => {
        const id = `n${sessions.length + 2}`
        setSessions([makeSession(id, words, project), ...sessions])
        setFresh([id, ...fresh])
        setChip("all")
        say(`Started a session in ${project} on its own branch`)
      },
    },
  })
  const box = (() => {
    if (!s)
      return (
        <FootSlot>
          {sel.selecting ? (
            <SelectionBar count={sel.picked.length} onDone={sel.clear}>
              <BarButton
                icon={CheckCheckIcon}
                label="Resolve"
                onClick={() => {
                  sel.picked.forEach(resolve)
                  sel.clear()
                }}
              />
              <BarButton icon={ArchiveIcon} label="Archive" onClick={() => setArchiving(true)} />
            </SelectionBar>
          ) : (
            starter.dock
          )}
        </FootSlot>
      )
    if (s.state === "approval")
      return (
        <FootSlot>
          <SlotCard
            title="Allow this command?"
            icon={ShieldAlertIcon}
            box={s.cmd}
            note={`Hermes runs it in this session’s own copy of the project, on ${s.branch}`}
            aside={
              s.pr && (
                <PrPill n={s.pr.n} passed={s.pr.passed} onClick={() => github(s.pr?.n ?? 0)} />
              )
            }
            acts={[
              { t: "Once", dark: true, go: () => approve(s.id, "once") },
              { t: "This session", go: () => approve(s.id, "session") },
              { t: "Always", go: () => approve(s.id, "always") },
              { t: "Deny", go: () => approve(s.id, "deny") },
            ]}
          />
        </FootSlot>
      )
    if (s.state === "plan")
      return (
        <FootSlot>
          <SlotCard
            title="The plan is ready"
            icon={MapIcon}
            note="On Auto, Hermes makes changes and runs commands without asking. With Accept edits, it asks before running commands."
            acts={[
              {
                t: "Start on Auto",
                dark: true,
                go: () => {
                  set(s.id, "working", { mode: "auto" })
                  say("Running the plan on Auto")
                },
              },
              {
                t: "Start with Accept edits",
                go: () => {
                  set(s.id, "working", { mode: "edits" })
                  say("Running the plan with Accept edits")
                },
              },
              {
                t: "Keep planning",
                go: () => {
                  set(s.id, "resting")
                  say("Say what to change, and Hermes plans again")
                },
              },
            ]}
          />
        </FootSlot>
      )
    if (s.state === "question")
      return (
        <FootSlot>
          <SlotCard
            title="Hermes asks"
            icon={MessageCircleQuestionIcon}
            box={s.question}
            note="Pick one, or type your own answer"
            acts={(s.options ?? []).map((o) => ({ t: o, go: () => answer(s.id, o) }))}
          >
            <PromptForm
              label="Or type your own answer"
              value={text}
              onChange={setText}
              onSend={() => {
                answer(s.id, text.trim())
                setText("")
              }}
              className="flex h-12 items-center gap-1.5 rounded-3xl bg-muted pr-1 pl-4 has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ring/60"
              after={(typed) => <SendButton typed={typed} label="Send the answer" />}
            />
          </SlotCard>
        </FootSlot>
      )
    const busy = s.state === "working"
    const stop = busy && !text.trim()
    return (
      <AskBox
        label={busy ? "Add to what it’s doing" : "Ask Hermes for more"}
        value={text}
        onChange={setText}
        onSend={() => {
          add(s.id, { me: true, t: text.trim() })
          set(s.id, "working")
          setText("")
        }}
        before={
          <span className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground">
            <PlusIcon aria-hidden className="size-5" />
            <ModeBadge mode={s.mode === "edits" ? "accept_edits" : s.mode} />
          </span>
        }
        send={
          stop ? (
            <button
              type="button"
              aria-label="Stop"
              onClick={() => {
                set(s.id, "resting", { since: "Idle since just now" })
                say("Stopped, with its sub-agents. It rests until you say more.")
              }}
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background"
            >
              <SquareIcon aria-hidden className="size-3.5 fill-current" />
            </button>
          ) : undefined
        }
      />
    )
  })()

  const waiting = sessions.filter((x) => isWaiting(x.state)).length
  if (blank) {
    return (
      <Hub
        bot={BOTS[0]}
        bare
        noRow
        wide="fill"
        head={
          <StartBack
            phone={phone}
            backTo="Code"
            onBack={() => say("Back to the Code board")}
          />
        }
        dock={starter.dock}
        over={starter.over}
      >
        <StartEmpty
          bot={BOTS[0]}
          repos={repos}
          selected={chosenRepos}
          onToggle={toggleRepo}
        />
      </Hub>
    )
  }
  return (
    <PageFrame
      current="code"
      bot={BOTS[0]}
      superAgent={superAgent}
      lines={{
        code: waiting
          ? { line: `${waiting} need${waiting === 1 ? "s" : ""} you`, tone: "info" }
          : { line: `${working.length} working`, tone: "green" },
      }}
      foot={box}
      over={
        <>
          {!s && starter.over}
          {s && sheet === "work" && (
            <PageSheet
              title={helper ? helper.goal : "The work"}
              sub={
                helper
                  ? subagentWords(helper.state, helper.model)
                  : `${s.project} · ${s.branch}`
              }
              subMono={!helper}
              onClose={() => {
                setSheet("")
                setHelper(undefined)
              }}
              flush
            >
              {helper ? (
                <div className="px-4">
                  <SubAgentChat
                    bot={BOTS[0]}
                    connection={{ server: "host.invalid", key: "story" }}
                    session={helper.id}
                    working={helper.state === "running" || helper.state === "starting"}
                    start="reading"
                  />
                </div>
              ) : (
                <WorkPanel
                  session={s}
                  onGithub={github}
                  onSay={say}
                  onFile={openFile}
                  onHelper={setHelper}
                />
              )}
            </PageSheet>
          )}
          {s && sheet === "file" && phone && (
            <ChangeSheet
              changes={editedOf(s)}
              path={file}
              onClose={() => {
                setFile("")
                setSheet("")
              }}
            />
          )}
          {s && menu && (
            <OptionsMenu label="Thread options" title={s.title} anchor={menuAnchor} onClose={() => setMenu(false)}>
              <ThreadMenuRows
                row={{ pinned: false, muted: false, archived: false }}
                code={{
                  resolve: () => {
                    setMenu(false)
                    resolve(s.id)
                    setOpen(null)
                    say(`Resolved ${s.title}`)
                  },
                  archive: () => {
                    setMenu(false)
                    setArchiving(true)
                  },
                }}
                onPin={() => { setMenu(false); say("Pinned") }}
                onRename={() => { setMenu(false); say("Opens Rename") }}
                onMute={() => { setMenu(false); say("Muted notifications") }}
                onArchive={() => setMenu(false)}
                onDelete={() => { setMenu(false); say("Asks to delete the conversation") }}
              />
            </OptionsMenu>
          )}
          {!s && archiving && (
            <CodeArchiveConfirm
              count={sel.picked.length}
              onArchive={() => {
                setSessions((all) => all.filter((one) => !sel.picked.includes(one.id)))
                setDone((all) => all.filter((one) => !sel.picked.includes(one.id)))
                sel.clear()
                setArchiving(false)
                say("Archived. You’ll hear what it kept when it’s done.")
              }}
              onCancel={() => setArchiving(false)}
            />
          )}
          {s && archiving && (
            <CodeArchiveConfirm
              onArchive={() => {
                setSessions((all) => all.filter((one) => one.id !== s.id))
                setOpen(null)
                setArchiving(false)
                say("Archived. You’ll hear what it kept when it’s done.")
              }}
              onCancel={() => setArchiving(false)}
            />
          )}
          {toast && <Toast>{toast}</Toast>}
        </>
      }
    >
      {page ?? <SelectionScope value={sel}>{home}</SelectionScope>}
    </PageFrame>
  )
}

/** The files a session changed whose edits the board holds, as the file sheet steps through them. */
const editedOf = (s: Session): FileChange[] =>
  s.changes.flatMap(([path, add, rem]) => {
    const calls = EDITS[path]
    return calls ? [{ path, add, rem, calls }] : []
  })

/** One lane of the board. A lane with nothing in it is left out: the lead line already counts it. */
function Band({
  name,
  dot,
  tone,
  count,
  children,
}: {
  name: string
  dot: string
  tone?: Tone
  count: number
  children: ReactNode
}) {
  if (!count) return null
  return (
    <section aria-label={name} className="flex flex-col gap-3">
      <SectionHead name={name} dot={dot} tone={tone} count={count} />
      {children}
    </section>
  )
}

/** Whether a session has anything for the work panel to show: until it does, none is drawn. */
const hasWork = (s: Session) =>
  Boolean(s.todos.length || s.changes.length || s.helpers.length || s.pr || s.made.length)

/** What a session has done so far, as one list beside the thread and in the phone's sheet. */
export function WorkPanel({
  session: s,
  onGithub,
  onSay,
  onFile,
  onHelper,
}: {
  session: Session
  onGithub?: (n: number) => void
  onSay?: (t: string) => void
  /** Opens a changed file's sheet, for a file whose edits the board holds. */
  onFile?: (path: string) => void
  /** Opens a sub-agent's transcript sheet. */
  onHelper?: (helper: WorkListHelper) => void
}) {
  const prs: PullRequest[] = s.pr
    ? [
        {
          repo: "gotsfather/hermesgots",
          number: s.pr.n,
          title: s.title,
          state: "open",
          checks: s.pr.passed ? "success" : "failure",
          url: `https://github.com/thehaseebahmed/hermesgots/pull/${s.pr.n}`,
        },
      ]
    : []
  return (
    <WorkList
      prs={prs}
      steps={s.todos.map(([t, kind]) => ({ t, kind }))}
      changes={s.changes.map(([path, add, rem]) => ({ path, add, rem }))}
      helpers={s.helpers}
      made={s.made.map(([name]) => ({ name }))}
      onOpenPr={() => onGithub?.(s.pr?.n ?? 0)}
      onOpenHelper={onHelper}
      onOpenChange={(path) =>
        EDITS[path] && onFile
          ? onFile(path)
          : onSay?.(`Shows what changed in ${path} on ${s.branch}`)
      }
    />
  )
}

function SessionPage({
  session: s,
  superAgent,
  extra,
  onBack,
  onMenu,
  menuAnchor,
  onWork,
  onFile,
  onGithub,
  onSay,
  onHelper,
  helper,
  onBackHelper,
  file,
  onCloseFile,
}: {
  session: Session
  superAgent: boolean
  extra: Said[]
  onBack: () => void
  onMenu: () => void
  menuAnchor: RefObject<HTMLButtonElement | null>
  onWork: () => void
  onFile: (path: string) => void
  onGithub: (n: number) => void
  onSay: (t: string) => void
  onHelper: (helper: WorkListHelper) => void
  helper: WorkListHelper | undefined
  onBackHelper: () => void
  file: string
  onCloseFile: () => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const bot = superAgent ? (BOTS.find((b) => b.id === s.who) ?? BOTS[0]) : BOTS[0]
  const viewing = file !== "" && editedOf(s).some((change) => change.path === file)
  const edited = viewing ? (
    <ChangeSheet key="file" changes={editedOf(s)} path={file} onClose={onCloseFile} embedded />
  ) : null
  const helperPane = helper ? (
    <SubAgentPane
      bot={bot}
      connection={{ server: "host.invalid", key: "story" }}
      session={helper.id}
      title={helper.goal}
      state={helper.state}
      model={helper.model}
      start="reading"
      onBack={onBackHelper}
    />
  ) : null
  const items = s.todos.map(([content, kind]) => ({
    content,
    status: kind === "done" ? "completed" : kind === "doing" ? "in_progress" : "pending",
  }))
  const prs: PullRequest[] = s.pr
    ? [
        {
          repo: "",
          number: s.pr.n,
          title: "",
          state: "open",
          checks: s.pr.passed ? "success" : "failure",
          url: null,
        },
      ]
    : []
  const head = sessionProgress({
    busy: s.state === "working",
    items,
    waiting: isWaiting(s.state),
    prs,
    work: hasWork(s),
  })
  const coin = head ? (
    <ProgressRing progress={head} bot={bot} />
  ) : (
    <CoinFace coin={bot} size={phone ? 32 : 36} />
  )
  const titleBlock = (
    <span className="min-w-0 flex-1">
      <span className="block truncate font-semibold">{s.title}</span>
      {phone && head ? (
        <span className={cn("block truncate text-xs leading-tight", progressLineClass(head.tone))}>
          {head.line}
        </span>
      ) : (
        <span className="block truncate font-mono text-xs text-muted-foreground">
          {s.project} · {s.branch}
        </span>
      )}
    </span>
  )
  return (
    <div className="flex h-full flex-col">
      <header
        className={cn(
          "flex items-center gap-3 border-b border-border",
          phone ? "px-3 py-2" : "px-7 py-3",
        )}
      >
        <BackButton to="Code" onClick={onBack} />
        {phone && head ? (
          <button
            type="button"
            aria-label="Open the work"
            onClick={onWork}
            className="-my-1 flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1 text-left"
          >
            {coin}
            {titleBlock}
          </button>
        ) : (
          <>
            {coin}
            {titleBlock}
          </>
        )}
        <button
          ref={menuAnchor}
          type="button"
          aria-label="Thread options"
          aria-haspopup="menu"
          onClick={onMenu}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
        >
          <EllipsisIcon aria-hidden className="size-5" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            "flex min-w-0 flex-col gap-3 overflow-y-auto",
            phone ? "flex-1 px-4 py-4" : "px-7 py-5",
            !phone && (hasWork(s) ? "flex-[1_1_736px]" : "flex-1"),
          )}
        >
          <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3">
            <p className="max-w-[85%] self-end rounded-[22px] bg-(--hub-soft) px-4 py-2.5">{s.ask}</p>
            {s.said && <p className="leading-relaxed">{s.said}</p>}
            {s.tools.length > 0 && (
              <div className="flex flex-col">
                {s.tools.map((t) => (
                  <ToolLine key={t.verb + t.what} tool={t} />
                ))}
              </div>
            )}
            {s.plan && <PlanCard steps={s.plan} />}
            {extra.map((m, i) => (
              <p
                key={i}
                className={cn(
                  "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2",
                  m.me ? "max-w-[85%] self-end rounded-[22px] bg-(--hub-soft) px-4 py-2.5" : "",
                )}
              >
                {m.t}
              </p>
            ))}
            {s.state === "working" && (
              <ToolLine
                tool={{ verb: s.todos.find(([, k]) => k === "doing")?.[0] ?? "Working", what: "" }}
                spin
              />
            )}
          </div>
        </div>
        {!phone && (hasWork(s) || viewing) && (
          <WorkAside device={device}>
            {edited ?? (helperPane ?? (
              <WorkPanel
                session={s}
                onGithub={onGithub}
                onSay={onSay}
                onFile={onFile}
                onHelper={onHelper}
              />
            ))}
          </WorkAside>
        )}
      </div>
    </div>
  )
}
