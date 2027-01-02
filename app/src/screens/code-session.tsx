/**
 * A coding session, as its thread shows it: the header names its project and branch, and its ring
 * carries the session's progress; its menu holds Resolve and Archive; the work beside the thread on a wide screen,
 * behind the header pill on a phone (its steps, the files its edits changed, its sub-agents, its pull
 * request and what it made); its mode on the box; and a plan waiting for a go in the box's place. A session is any of the bot's threads in a project, so this adds to the thread
 * rather than replacing it.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  MapIcon,
} from "lucide-react"

import type { Bot } from "@/components/bots"
import { SlotCard, WorkAside, WorkList } from "@/components/code-parts"
import { PageSheet } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { ReadOnlyCard, type CodeThreadActions } from "@/components/threads-screen"
import { CodeArchiveConfirm } from "@/components/code-archive-confirm"
import type { ThreadProgress } from "@/components/thread-bar"
import { ChangeSheet } from "@/components/change-sheet"
import type { ChatPlace } from "@/screens/chat-place"
import { db } from "@/lib/db"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { prsIn } from "@/lib/project-board"
import { PROJECT_FEATURES as F } from "@/lib/projects-host"
import {
  branchOf,
  keepWorkspace,
  modeOfChat,
  readSessionLibrary,
  readWorkspace,
  setWorkspaceMode,
  startClose,
  closeNow,
  followClose,
} from "@/lib/session-host"
import {
  changesOf,
  planApprovalMessage,
  prLine,
  sessionPr,
  sessionProgress,
  subagentState,
  subagentWords,
  type ModeControl,
  type SessionClose,
  type SessionMode,
  type WorkListHelper,
} from "@/lib/session-work"
import { tell } from "@/lib/tell"
import { archiveThreads, resolveThreads } from "@/lib/thread-marks"
import { isArchived, titleOf } from "@/lib/threads"
import { jobWords, oneLine } from "@/lib/words"
import { useHostRead, useProjectList, useSessionPrs } from "@/screens/host-reads"
import { useMinute } from "@/lib/use-minute"
import { useHoldPage } from "@/lib/motion"
import { useChat, useProfile } from "@/lib/shared-records"
import { SubAgentChat, SubAgentPane } from "./sub-agent-sheet"
import { JobPane, JobView } from "./job-sheet"
import { useLiveRuns, type BackgroundJob } from "@/lib/live-runs"
import { usePreviewer } from "@/screens/use-previewer"

export interface CodeSessionOptions {
  /** The session's chat, once it has one. */
  chatId?: string
  onScreen: boolean
  onBack: () => void
}

export interface CodeSessionPlace {
  /** Whether this thread is a coding session at all: one in a project. */
  on: boolean
  /** What its header says, and the session’s lifecycle actions for the thread menu. */
  header: { title: string; line: string; actions: CodeThreadActions } | null
  /** The header pill's ring, line and dot; null when resolved or with nothing to show. */
  progress: ThreadProgress | null
  /** The work beside the thread on a tablet or desktop. */
  aside: ReactNode
  /** The session's mode, for + badge and + menu switch; absent once resolved. */
  mode?: ModeControl
  slot: ReactNode
  over: ReactNode
  /** Opens a sub-agent's chat in the work panel; false when this screen has no panel to show it in. */
  openAgent?: (session: string) => boolean
}

export function useCodeSession(
  bot: Bot,
  chat: ChatPlace,
  { chatId, onScreen, onBack }: CodeSessionOptions,
): CodeSessionPlace {
  const device = useDevice()
  const phone = device === "phone"
  const profile = useProfile(bot.id)
  const row = useChat(chatId)
  const on = Boolean(onScreen && row && typeof row.projectId === "string")
  // Until its row answers, the page can't say whether this thread is a coding session at all: the
  // header, the work beside it and the sidebar's place all wait on it.
  useHoldPage(Boolean(onScreen && chatId && row?.id !== chatId))
  const baseUrl = on ? profile?.baseUrl : undefined
  const apiKey = on ? profile?.apiKey : undefined
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const info = usePluginInfo(host)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const now = useMinute()
  const list = useProjectList(host, on && has(F.list), `session:${bot.id}`, profile)
  const rows = useMemo(() => (on && row ? [row] : []), [on, row])
  const prRead = useSessionPrs(host, has(F.prs), rows, now, profile)
  const snap = chat.snap
  const turns = snap?.turns.length ?? 0
  const library = useHostRead(host, {
    offered: on && has(F.library),
    read: (h, signal) => readSessionLibrary(h, row!.hermesSessionId, signal),
    key: `made:${row?.hermesSessionId}:${turns}`,
    cache: { kind: "session-library", item: row?.hermesSessionId ?? "" },
    profile,
    kinds: ["session", "closes"],
  })
  const preview = usePreviewer({
    host,
    hostName: bot.host,
    others: "Same folder",
    embedded: !phone,
    onQuote: chat.quote,
    closeOnQuote: phone,
  })
  // A plan is saved during a turn, so the workspace is read again whenever a turn ends: that is
  // how a finished plan reaches the box, and how a session opened here learns its branch.
  const idle = !snap?.busy
  const workspaceSession = on && has("sessions") ? row?.hermesSessionId : undefined
  const chatRow = row?.id
  useEffect(() => {
    if (!host || !workspaceSession || !chatRow || !idle) return
    const controller = new AbortController()
    readWorkspace(host, workspaceSession, controller.signal).then(
      (workspace) => {
        if (workspace && !controller.signal.aborted) void keepWorkspace(chatRow, workspace)
      },
      // An unreachable host leaves what the row last held.
      () => undefined,
    )
    return () => controller.abort()
  }, [host, workspaceSession, chatRow, idle, turns])
  const [sheet, setSheet] = useState<"" | "work">("")
  const [archiveFor, setArchiveFor] = useState<string>()
  const closing = useRef(false)
  const [file, setFile] = useState("")
  /** The sub-agent whose transcript sheet is open, by the child session's id. */
  const [helperId, setHelperId] = useState<string>()
  /** The background job whose output is open, by the job's id. */
  const [jobId, setJobId] = useState<string>()
  const [busy, setBusy] = useState(false)
  /** While a mode change is on its way to the host, so the + menu can spin and refuse taps. */
  const [savingMode, setSavingMode] = useState(false)
  /** The plan set aside with Keep planning, by its file, so a new plan asks again. */
  const [keptPlanning, setKeptPlanning] = useState<string>()

  const watched = useMemo(() => (onScreen && profile ? [profile] : []), [onScreen, profile])
  const liveRuns = useLiveRuns(watched)
  const jobs = liveRuns.get(bot.id)?.jobs[row?.hermesSessionId ?? ""] ?? []
  const openedJob = jobId ? jobs.find((job) => job.id === jobId) : undefined

  const items = (snap?.todos?.items ?? []).filter((item) => item.status !== "cancelled")
  const done = items.filter((item) => item.status === "completed").length
  const steps = items.map((item) => ({
    t: item.content,
    kind: (item.status === "completed"
      ? "done"
      : item.status === "in_progress"
        ? "doing"
        : "todo") as "done" | "doing" | "todo",
  }))
  const changes = changesOf(snap?.turns ?? [])
  /** Every sub-agent of the session, working or finished, as the work list and its pane read one. */
  const helpers: WorkListHelper[] = (snap?.thread.agents ?? []).map((agent) => ({
    id: agent.id,
    goal: oneLine(agent.goal, 80) ?? agent.goal,
    state: subagentState(agent.status),
    model: agent.model ?? undefined,
  }))
  const openedHelper = helperId ? helpers.find((one) => one.id === helperId) : undefined
  /**
   * Whether the session still runs, as the chat and the sidebar say it: a run, a wake the host still
   * owes, a sub-agent or a background job it left at work.
   * A to-do item left in progress by an ended run is the step it stopped on, not work in hand.
   */
  const live =
    Boolean(snap?.working) ||
    helpers.some((one) => one.state === "running" || one.state === "starting") ||
    jobs.length > 0
  const connection =
    profile?.baseUrl !== undefined && profile.apiKey !== undefined
      ? { server: profile.baseUrl, key: profile.apiKey }
      : undefined
  const showHelper = (session: string) => {
    setHelperId(session)
    setJobId(undefined)
    setFile("")
    preview.close()
    if (phone) setSheet("work")
  }
  /** Opens a background job's output in the work panel, or in the phone's work sheet. */
  const showJob = (job: BackgroundJob) => {
    setJobId(job.id)
    setHelperId(undefined)
    setFile("")
    preview.close()
    if (phone) setSheet("work")
  }
  /** Swaps the work panel for a sub-agent's chat; false when the panel cannot show one. */
  const openAgent = (session: string): boolean => {
    if (!helpers.some((one) => one.id === session)) return false
    if (!on && phone) return false
    showHelper(session)
    return true
  }
  const helperPane =
    openedHelper && connection ? (
      <SubAgentPane
        bot={bot}
        connection={connection}
        session={openedHelper.id}
        title={openedHelper.goal}
        state={openedHelper.state}
        model={openedHelper.model}
        onBack={() => setHelperId(undefined)}
      />
    ) : undefined
  const jobPane =
    openedJob && connection ? (
      <JobPane
        connection={connection}
        session={row?.hermesSessionId ?? ""}
        job={openedJob}
        onBack={() => setJobId(undefined)}
      />
    ) : undefined
  /** A changed file opens over the work list it was picked from, so the sheet below stays. */
  const openEdits = (path: string) => {
    setFile(path)
  }
  /** What any thread has done that the work beside it shows: its steps, changes and sub-agents. */
  const threadWork = (
    <WorkList
      steps={steps}
      changes={changes}
      helpers={helpers}
      jobs={jobs}
      live={live}
      onOpenChange={openEdits}
      onOpenHelper={(helper) => showHelper(helper.id)}
      onOpenJob={showJob}
    />
  )
  const editing =
    file !== "" ? (
      <ChangeSheet
        key="file"
        changes={changes}
        path={file}
        onClose={() => setFile("")}
        embedded={!phone}
      />
    ) : null

  // A thread outside a project has no session's work, but on a wide screen its steps, changes and
  // sub-agents still sit beside it, once it has any; a phone shows Steps in the composer.
  if (!on && onScreen && row && !phone && (items.length || changes.length || helpers.length || jobs.length))
    return {
      on: false,
      header: null,
      progress: null,
      aside: (
        <WorkAside device={device}>
          {editing ?? (helperPane ?? jobPane ?? threadWork)}
        </WorkAside>
      ),
      mode: undefined,
      slot: null,
      over: null,
      openAgent,
    }

  if (!on || !row)
    return {
      on: false,
      header: null,
      progress: null,
      aside: null,
      mode: undefined,
      slot: null,
      over: null,
    }

  const session = row.hermesSessionId
  const title = titleOf(row)
  const branch = branchOf(row)
  const project = list.projects?.find((p) => p.id === row.projectId)?.name
  const where = [project, branch].filter(Boolean).join(" · ")
  const mode = modeOfChat(row)
  const prs = prRead.forSession(host?.baseUrl, session) ?? prsIn(row.prs)
  const pr = sessionPr(prs)
  const resolved = typeof row.resolvedAt === "number"
  const archived = isArchived(row)
  const canClose = has("closes") || has("close")

  const madeFolders = library.value ?? []
  const made = madeFolders.flatMap((folder) => folder.files).sort((a, b) => b.at - a.at)

  /** Opens a Library file in the Previewer, beside the other files in its library folder. */
  const openMade = (path: string) => {
    const folder = madeFolders.find((one) => one.files.some((file) => file.path === path))
    if (!folder) return
    preview.open(
      folder.files.map((file) => ({
        path: file.path,
        name: file.name,
        at: file.at,
        where: folder.name,
        from: bot.name,
      })),
      folder.files.findIndex((file) => file.path === path),
    )
  }

  const failure = (error: unknown) =>
    tell(
      error instanceof Error && error.message ? error.message : `Couldn’t reach ${bot.host}`,
      "failure",
    )

  const changeMode = async (next: SessionMode) => {
    if (!host || busy || savingMode) return false
    setSavingMode(true)
    setBusy(true)
    try {
      const workspace = has("sessions") ? await setWorkspaceMode(host, session, next) : null
      if (workspace) await keepWorkspace(row.id, workspace)
      // The host clears a waiting plan on any change of mode; an older plugin's row does the same.
      else await db.conversations.update(row.id, { mode: next, planPending: false })
      return true
    } catch (error) {
      failure(error)
      return false
    } finally {
      setSavingMode(false)
      setBusy(false)
    }
  }

  /** A racing menu action must not look like it did something when another action still owns the session. */
  const actionBusy = () => {
    if (!busy && !closing.current) return false
    tell("Please wait for the current session action to finish.", "warning")
    return true
  }

  const resolve = async () => {
    if (actionBusy()) return
    const current = await db.conversations.get(row.id)
    if (!current || isArchived(current) || current.resolvedAt) return
    await resolveThreads([row.id])
    onBack()
  }

  /** What a finished close kept, in the toast's words. */
  const closeWords = (close: SessionClose) =>
    close.state === "failed"
      ? `Couldn’t finish archiving “${title}”: ${close.error ?? "try again"}`
      : close.kept
        ? `Archived “${title}”. ${close.kept === 1 ? "A copy" : `${close.kept} copies`} with uncommitted or unpushed work ${close.kept === 1 ? "was" : "were"} kept.`
        : `Archived “${title}”`

  const archive = async () => {
    if (actionBusy() || !host || !profile || !canClose) return
    closing.current = true
    setBusy(true)
    setArchiveFor(undefined)
    try {
      const current = await db.conversations.get(row.id)
      if (!current || isArchived(current)) return
      // A plugin with `closes` takes the close and finishes it on its own; an older one closes in the request.
      const close = has("closes") ? await startClose(host, session) : await closeNow(host, session)
      if (close.state !== "closing" && close.state !== "done")
        return void tell.error(close.state === "failed" ? closeWords(close) : "The host didn’t accept the archive. Try again.")
      const warning = await archiveThreads(profile, [row.id], true, { closed: true })
      if (warning) tell.error(warning)
      onBack()
      if (close.state === "done") {
        if (close.kept) tell(closeWords(close))
        return
      }
      // What it kept, or why it couldn't finish, is told when the host is done, wherever the reader is.
      void followClose(host, session).then((done) => {
        if (done.state === "failed") tell.error(closeWords(done))
        else if (done.state === "done" && done.kept) tell(closeWords(done))
      })
    } catch (error) {
      failure(error)
    } finally {
      closing.current = false
      setBusy(false)
    }
  }

  const header = {
    title,
    line: where,
    actions: {
      resolve: !resolved && !archived ? () => void resolve() : undefined,
      archive: () => {
        if (actionBusy() || archived) return
        if (!canClose) {
          tell("This host can’t archive code sessions. Update its Gots plugin first.", "warning")
          return
        }
        setArchiveFor(row.id)
      },
    },
  }

  const prLook = pr && prLine(pr)

  const panel = (
    <WorkList
      prs={prs}
      steps={steps}
      changes={changes}
      helpers={helpers}
      jobs={jobs}
      live={live}
      made={made.map((file) => ({ name: file.name, path: file.path }))}
      onOpenChange={openEdits}
      onOpenHelper={(helper) => {
        setHelperId(helper.id)
        setJobId(undefined)
      }}
      onOpenJob={showJob}
      onOpenMade={(file) => {
        if (file.path) openMade(file.path)
      }}
    />
  )

  // Nothing is drawn beside the thread until there is work to show: no stand-in while it loads.
  // Opening a file from the Library or a changed file swaps the work list for that viewer in the
  // same pane, so they are always the pane's own width.
  const work =
    items.length > 0 ||
    changes.length > 0 ||
    helpers.length > 0 ||
    jobs.length > 0 ||
    Boolean(prLook) ||
    made.length > 0
  const aside = !phone && work && (
    <WorkAside device={device}>
      {editing ?? (preview.showing ? preview.node : (helperPane ?? jobPane ?? panel))}
    </WorkAside>
  )

  // The mode sits on the + button as its badge and moves in the + menu.
  const modeForBox: ModeControl | undefined = !resolved && !archived
    ? {
        value: mode,
        saving: savingMode,
        onChange: async (next) => changeMode(next),
      }
    : undefined
  const planFile = typeof row.planFile === "string" ? row.planFile : ""
  const planWaits =
    !resolved && !archived && row.planPending === true && !snap?.busy && keptPlanning !== (planFile || "plan")
  const start = (next: SessionMode) =>
    void changeMode(next).then((took) => {
      if (!took) return
      void chat.say(planApprovalMessage(planFile))
    })
  // A session the host won't take another turn in (its project or a repository went) says why in
  // the box's place, once it's quiet.
  const blocked = typeof row.blocked === "string" && row.blocked && !snap?.busy ? row.blocked : ""

  // The header pill's ring, line and dot, from the same reads the work panel draws.
  const waiting = Boolean(planWaits || blocked || snap?.thread.waiting)
  const head = sessionProgress({
    resolved: resolved || archived,
    busy: Boolean(snap?.busy),
    items,
    waiting,
    prs,
    work,
    jobs: jobs.length,
  })
  const progress: ThreadProgress | null = head && {
    frac: head.frac,
    spin: head.spin,
    line: head.line,
    lineTone: head.tone,
    dot: head.dot,
    label: (() => {
      const parts = [title.replace(/[.!?]+$/, "").trim()]
      if (waiting) parts.push("Waiting for you")
      if (items.length > 0) {
        parts.push(`${done} of ${items.length} steps done`)
        if (done < items.length) {
          const now =
            items.find((item) => item.status === "in_progress")?.content ??
            items.find((item) => item.status !== "completed")?.content
          if (now) parts.push(`Now: ${now}`)
        }
      }
      if (snap?.busy && items.length === 0) parts.push("Working")
      if (jobs.length > 0 && !snap?.busy) parts.push(jobWords(jobs.length))
      if (pr && prLook) parts.push(`Pull request ${pr.number}, ${prLook.words}`)
      parts.push("Open the work")
      return `${parts.filter(Boolean).join(". ")}.`
    })(),
    open: () => setSheet("work"),
  }

  const slot = archived ? (
    <ReadOnlyCard reason="It is archived. Unarchive the conversation from its options to use it again." />
  ) : blocked ? (
    <ReadOnlyCard reason={blocked} />
  ) : (
    planWaits && (
      <div className="px-4">
        <SlotCard
          title="The plan is ready"
          icon={MapIcon}
          note={`On Auto, ${bot.name} makes changes and runs commands without asking. With Accept edits, it asks before running commands.`}
          acts={[
            { t: "Start on Auto", dark: true, go: () => start("auto") },
            { t: "Start with Accept edits", go: () => start("accept_edits") },
            {
              t: "Keep planning",
              // Set aside here at once, and on the host, so the plan doesn't ask again anywhere.
              go: () => {
                setKeptPlanning(planFile || "plan")
                void changeMode("plan")
              },
            },
          ]}
        />
      </div>
    )
  )

  const over = (
    <>
      <Presence>
        {sheet === "work" && (
          <PageSheet
            key="work"
            title={openedJob ? openedJob.description : openedHelper ? openedHelper.goal : "The work"}
            sub={
              openedJob
                ? "Running"
                : openedHelper
                  ? subagentWords(openedHelper.state, openedHelper.model)
                  : where || title
            }
            subMono={!openedHelper && !openedJob}
            onClose={() => {
              setSheet("")
              setHelperId(undefined)
              setJobId(undefined)
            }}
            flush
          >
            {openedJob && connection ? (
              <div className="px-4">
                <JobView connection={connection} session={session} job={openedJob} />
              </div>
            ) : openedHelper && connection ? (
              <div className="px-4">
                <SubAgentChat
                  bot={bot}
                  connection={connection}
                  session={openedHelper.id}
                  working={
                    openedHelper.state === "running" || openedHelper.state === "starting"
                  }
                />
              </div>
            ) : (
              <div className="overflow-y-auto">{panel}</div>
            )}
          </PageSheet>
        )}
      </Presence>
      {archiveFor === row.id && !archived && (
        <CodeArchiveConfirm
          onArchive={() => void archive()}
          onCancel={() => setArchiveFor(undefined)}
        />
      )}
      {/* A file the work pane opens is drawn after the sheets, so it rises over the one that opened
          it rather than swapping places with it. */}
      {phone && preview.node}
      {phone && <Presence>{editing}</Presence>}
    </>
  )

  return { on: true, header, progress, aside, mode: modeForBox, slot, over, openAgent }
}
