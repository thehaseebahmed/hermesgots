/**
 * Code, with a real bot: its coding sessions sorted into what needs you, what's working, what's
 * ready and what's resting, and the composer that starts a new one in a project. Clicking or
 * focusing the composer box opens the blank New code session page. A session is one of the bot's
 * threads in a project, so opening one opens that thread, where the work sits beside it. What the
 * host can't do stays hidden: a session's whole diff against main needs plugin work, and the app
 * never merges a pull request.
 *
 * The bands are `lib/session-work.ts`'s, the session routes `lib/session-host.ts`'s.
 */
import { useLiveQuery } from "dexie-react-hooks"
import {
  ArchiveIcon,
  CheckCheckIcon,
  CircleAlertIcon,
  CodeXmlIcon,
  MapIcon,
  MessageCircleQuestionIcon,
  ShieldAlertIcon,
  XCircleIcon,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import type { Bot } from "@/components/bots"
import { CodeArchiveConfirm } from "@/components/code-archive-confirm"
import { NeedView, SessionRow, WorkingRow, type Act } from "@/components/code-parts"
import { BarButton, SelectionBar, SelectionScope, useSelection } from "@/components/selection"
import { StartEmpty } from "@/components/start-empty"
import { useThreadStart, type ThreadsSend } from "@/components/thread-start"
import { PageTitle, PillButton, SectionHead, PageTopBar } from "@/components/page-frame"
import { NearRows } from "@/components/near-rows"
import { useDevice } from "@/components/responsive"
import { EmptyState, FilterChips, GREEN_FILL, LeadParts, type Tone } from "@/components/work-marks"
import { readTodos, type Connection } from "@/chat-next/api"
import { progressOf } from "@/chat-next/todos"
import { unreadOf } from "@/lib/attention"
import { db, type Profile } from "@/lib/db"
import { NO_RUNS, refreshRuns, useLiveRuns } from "@/lib/live-runs"
import { endedWith, useNoticeNews } from "@/lib/notice-news"
import { openLink } from "@/lib/open-link"
import { updateTarget, usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { dayWords, prsIn, sessionRepos, startable } from "@/lib/project-board"
import { PROJECT_FEATURES as F } from "@/lib/projects-host"
import { answerWait, branchOf } from "@/lib/session-host"
import {
  codeBoardOf,
  codeLead,
  DONE_FIRST,
  DONE_PAGE,
  needWords,
  RESTING_MS,
  startsCode,
  type CodeCard,
  type CodeSession,
} from "@/lib/session-work"
import { tell } from "@/lib/tell"
import {
  chosenProject,
  chosenRepos,
  readCodeStart,
  saveCodeStart,
  toggleRepo as toggledRepo,
  type CodeStartChoice,
} from "@/lib/code-start-choice"
import { refusedWords } from "@/lib/selection"
import { archiveThreads, resolveThreads } from "@/lib/thread-marks"
import { isThread, titleOf, whenOf } from "@/lib/threads"
import { jobWords } from "@/lib/words"
import { cn } from "@/lib/utils"
import { useProjectList, useSessionPrs } from "@/screens/host-reads"
import { useMinute } from "@/lib/use-minute"
import { useProfile } from "@/lib/shared-records"

const NO_PROFILES: Profile[] = []
/** How often a working session's to-do list is read again for its card. */
const TODOS_MS = 20_000

export type CodeStartExtra = ThreadsSend

export interface CodePlaceOptions {
  onScreen: boolean
  newSession?: boolean
  /** Opens one of the bot's chats: a session. */
  onThread: (chatId: string) => void
  /** Starts a session in a project with its first message. */
  onStart: (projectId: string, words: string, extra?: CodeStartExtra) => void
  /** Opens the blank New code session page. */
  onNewSession: () => void
  /** Opens Projects, where a project is made. */
  onProjects: () => void
  onBack: () => void
  backTo?: string
  onSearch: () => void
  /** The Code board sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
}

const NEED_ICON: Record<string, LucideIcon> = {
  approval: ShieldAlertIcon,
  plan: MapIcon,
  question: MessageCircleQuestionIcon,
  stalled: CircleAlertIcon,
  failed: XCircleIcon,
}

export function useCodePlace(bot: Bot, options: CodePlaceOptions) {
  const {
    onScreen,
    newSession,
    onThread,
    onStart,
    onNewSession,
    onProjects,
    onBack,
    backTo,
    onSearch,
    homeRow,
  } = options
  const phone = useDevice() === "phone"
  const profile = useProfile(bot.id)
  const baseUrl = onScreen ? profile?.baseUrl : undefined
  const apiKey = onScreen ? profile?.apiKey : undefined
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const info = usePluginInfo(host)
  const has = (feature: string) => Boolean(info?.features.includes(feature))

  const list = useProjectList(host, has(F.list), `code:${bot.id}`)
  const chats = useLiveQuery(
    () => db.conversations.where("profileId").equals(bot.id).toArray(),
    [bot.id],
  )
  const sessions = useMemo(
    () =>
      (chats ?? []).filter((c) => isThread(c) && typeof c.projectId === "string" && !c.archived),
    [chats],
  )
  const sel = useSelection(
    useMemo(() => sessions.map((c) => c.id), [sessions]),
    onScreen && !newSession,
  )
  const [archiving, setArchiving] = useState<string[]>()
  const watched = useMemo(
    () => (profile && onScreen && !newSession ? [profile] : NO_PROFILES),
    [profile, onScreen, newSession],
  )
  const runs = useLiveRuns(watched).get(bot.id) ?? NO_RUNS
  const notice = useNoticeNews()
  const ended = useMemo(
    () => (Object.keys(notice).length ? { ...runs, ended: endedWith(runs.ended, notice) } : runs),
    [runs, notice],
  )
  const now = useMinute()
  const prRead = useSessionPrs(host, !newSession && has(F.prs), sessions, now)
  const working = sessions.map((c) => c.hermesSessionId).filter((id) => runs.running.has(id))
  const todos = useWorkingTodos(host, working)

  const [chip, setChip] = useState("all")
  const [doneShown, setDoneShown] = useState(DONE_FIRST)
  const doneSentinel = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState<string>()
  const [held, setHeld] = useState<{ botId: string; choice: CodeStartChoice }>(() => ({
    botId: bot.id,
    choice: readCodeStart(bot.id),
  }))
  const remembered = held.botId === bot.id ? held.choice : readCodeStart(bot.id)

  const projects = list.projects
  const named = new Map((projects ?? []).map((p) => [p.id, p.name]))
  const ready = startable(projects)

  const codeSessions: CodeSession[] = sessions.map((c) => {
    const id = c.hermesSessionId
    const helpers = runs.subagents[id] ?? 0
    const todo = todos[id]
    const progress = todo && progressOf(todo)
    return {
      id: c.id,
      session: id,
      title: titleOf(c),
      project: named.get(c.projectId as string) ?? "A project",
      branch: branchOf(c),
      at: c.updatedAt,
      resolvedAt: typeof c.resolvedAt === "number" ? c.resolvedAt : undefined,
      wait: runs.waiting[id],
      running: runs.running.has(id) || helpers > 0 || (runs.jobs[id]?.length ?? 0) > 0,
      unread: unreadOf(c, ended),
      helpers,
      jobs: runs.jobs[id]?.length,
      prs: prRead.held[id] ?? prsIn(c.prs),
      steps: progress?.total
        ? {
            ...progress,
            now: todo?.items.find((item) => item.status === "in_progress")?.content,
          }
        : undefined,
    }
  })
  const chips = [...new Set(sessions.map((c) => c.projectId as string))]
    .filter((id) => named.has(id))
    .map((id) => ({ key: id, name: named.get(id)! }))
  const chosen = chip === "all" || chips.some((c) => c.key === chip) ? chip : "all"
  const visible = codeSessions.filter(
    (s) => chosen === "all" || sessions.find((c) => c.id === s.id)?.projectId === chosen,
  )
  const board = codeBoardOf(visible, now, (at) => dayWords(at, now))
  const lead = codeLead(board)
  const doneMore = board.resolved.length > doneShown
  const autoDone = doneShown > DONE_FIRST
  const moreThisWeek = board.resolved
    .slice(doneShown)
    .filter((card) => card.resolvedAt !== undefined && now - card.resolvedAt < RESTING_MS).length
  useEffect(() => {
    if (!autoDone || !doneMore) return
    const node = doneSentinel.current
    if (!node || typeof IntersectionObserver === "undefined") return
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          setDoneShown((shown) => shown + DONE_PAGE)
      },
      { rootMargin: "200px" },
    )
    watcher.observe(node)
    return () => watcher.disconnect()
  }, [autoDone, doneMore, board.resolved.length])

  const connection: Connection | undefined = host && { server: host.baseUrl, key: host.apiKey }
  /** Answers a waiting command from its card; the session's page asks where it can't. */
  const allow = async (card: CodeCard, choice: "once" | "deny") => {
    if (!connection || busy) return
    setBusy(card.id)
    try {
      const took = await answerWait(connection, card.session, choice)
      if (!took) {
        tell("That changed. Open it to answer.", "warning")
        return
      }
      if (choice === "deny") tell(`Denied. ${bot.name} looks for another way.`)
      else tell("Allowed once", "accept")
      if (profile) refreshRuns(profile)
    } catch (error) {
      tell(
        error instanceof Error && error.message ? error.message : `Couldn’t reach ${bot.host}`,
        "failure",
      )
    } finally {
      setBusy(undefined)
    }
  }
  const github = (card: CodeCard): Act[] =>
    card.pr?.url
      ? [
          {
            t: "GitHub",
            label: `Open #${card.pr.number} on GitHub`,
            go: () => openLink(card.pr!.url!),
          },
        ]
      : []
  const open = (card: CodeCard): Act => ({
    t: "Open",
    label: `Open ${card.title}`,
    go: () => onThread(card.id),
  })

  const needActs = (card: CodeCard): Act[] => {
    const wait = card.wait
    if (!wait) return [{ ...open(card), dark: true }, ...github(card)]
    if (wait.kind === "approval")
      return [
        { t: "Allow once", dark: true, go: () => void allow(card, "once") },
        { t: "Deny", go: () => void allow(card, "deny") },
        open(card),
      ]
    if (wait.kind === "plan")
      return [{ t: "Read the plan", dark: true, go: () => onThread(card.id) }]
    if (wait.kind === "question")
      return [
        { t: "Answer", dark: true, label: `Answer ${card.title}`, go: () => onThread(card.id) },
      ]
    return [{ ...open(card), dark: true }]
  }

  const empty = sessions.length === 0
  const noPlugin = Boolean(info) && !has(F.list)
  const noProjects = projects !== undefined && ready.length === 0

  const title = (
    <PageTitle
      title="Code"
      sub={
        noPlugin
          ? `The Gots plugin on ${bot.host} has no projects yet. Update it to use Code.`
          : list.failed && !projects
            ? `Couldn’t reach ${bot.host}`
            : (
                <LeadParts
                  parts={
                    empty
                      ? [{ t: "No sessions yet" }]
                      : [
                          {
                            t: `${lead.needs} ${lead.needs === 1 ? "needs" : "need"} you`,
                            tone: lead.needs ? "info" : undefined,
                          },
                          { t: ", " },
                          { t: `${lead.working} working`, tone: "green" },
                          { t: ` and ${board.ready.length} ready` },
                        ]
                  }
                />
              )
      }
    />
  )

  const body = (
    <div
      className={cn(
        "flex flex-col gap-6",
        phone ? "pb-6" : "mx-auto w-full max-w-[1120px] px-7 pt-7 pb-8",
      )}
    >
      {phone && !homeRow ? (
        <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch}>
          {title}
        </PageTopBar>
      ) : (
        title
      )}
      {list.failed && !projects && (
        <div>
          <PillButton size={44} onClick={list.reread}>
            Try again
          </PillButton>
        </div>
      )}
      {!empty && chips.length > 1 && (
        <FilterChips
          label="Which project"
          value={chosen}
          onChange={(next) => {
            setChip(next)
            setDoneShown(DONE_FIRST)
          }}
          items={[{ key: "all", name: "All" }, ...chips]}
        />
      )}
      {noPlugin ? null : empty ? (
        projects &&
        (noProjects ? (
          <EmptyState
            icon={<CodeXmlIcon />}
            className="pt-16"
            action={
              <PillButton dark size={48} className="px-6 text-base" onClick={onProjects}>
                Open Projects
              </PillButton>
            }
          >
            {bot.name} codes in a project. Make one in Projects first.
          </EmptyState>
        ) : (
          <EmptyState icon={<CodeXmlIcon />} className="pt-16">
            Nothing is being built. Ask {bot.name} for a change below, and it works on its own
            branch in your project.
          </EmptyState>
        ))
      ) : (
        <>
          <Band name="Needs you" dot="bg-info" tone="info" count={board.needs.length}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {board.needs.map((card) => {
                const kind = card.wait?.kind ?? "failed"
                return (
                  <NeedView
                    key={card.id}
                    why={needWords(card)}
                    icon={NEED_ICON[kind]}
                    title={card.title}
                    where={card.where}
                    box={card.wait?.kind === "approval" ? card.wait.command : undefined}
                    mono
                    unread={card.unread}
                    acts={needActs(card)}
                    onOpen={() => onThread(card.id)}
                    pickKey={card.id}
                  />
                )
              })}
            </div>
          </Band>
          <Band name="Working" dot={GREEN_FILL} tone="green" count={board.working.length}>
            <div className="flex flex-col">
              {board.working.map((card) => (
                <WorkingRow
                  key={card.id}
                  title={card.title}
                  where={card.where}
                  step={card.steps?.now ?? (card.jobs ? jobWords(card.jobs) : "Working")}
                  steps={card.steps}
                  helpers={card.helpers}
                  when={whenOf(card.at, now)}
                  unread={card.unread}
                  onOpen={() => onThread(card.id)}
                  pickKey={card.id}
                />
              ))}
            </div>
          </Band>
          <Band name="Ready" dot={GREEN_FILL} tone="green" count={board.ready.length}>
            <div className="flex flex-col divide-y divide-border">
              {board.ready.map((card) => (
                <SessionRow
                  key={card.id}
                  ready
                  title={card.title}
                  sub={`${card.sub} · ${card.project}`}
                  unread={card.unread}
                  onOpen={() => onThread(card.id)}
                  acts={github(card)}
                  pickKey={card.id}
                />
              ))}
            </div>
          </Band>
          <Band name="Idle" dot="bg-muted-foreground/60" count={board.resting.length}>
            <div className="flex flex-col divide-y divide-border">
              <NearRows
                rows={board.resting}
                height={() => 64}
                gap={1}
                className="flex flex-col divide-y divide-border"
                row={(card) => (
                  <SessionRow
                    key={card.id}
                    title={card.title}
                    sub={`${card.sub} · ${card.project}`}
                    unread={card.unread}
                    onOpen={() => onThread(card.id)}
                    pickKey={card.id}
                  />
                )}
              />
            </div>
          </Band>
          <Band name="Done" dot="bg-muted-foreground/60" count={board.resolved.length}>
            <div className="flex flex-col divide-y divide-border">
              {board.resolved.slice(0, doneShown).map((card) => (
                <SessionRow
                  key={card.id}
                  title={card.title}
                  sub={`${card.sub} · ${card.project}`}
                  unread={card.unread}
                  onOpen={() => onThread(card.id)}
                  pickKey={card.id}
                />
              ))}
            </div>
            {doneMore && doneShown === DONE_FIRST && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setDoneShown((shown) => shown + DONE_PAGE)}
                  className="h-11 rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
                >
                  {moreThisWeek > 0 ? `${moreThisWeek} more resolved this week` : "Show older"}
                </button>
              </div>
            )}
            {doneMore && autoDone && <div ref={doneSentinel} aria-hidden className="h-px" />}
          </Band>
        </>
      )}
    </div>
  )

  const project = ready.find((p) => p.id === chosenProject(remembered, ready))
  const projectRepos = project ? sessionRepos(project) : []
  const repoPaths = projectRepos.map((one) => one.path)
  const rememberedPaths = project ? remembered.repos[project.id] : undefined
  const selectedRepos = project ? chosenRepos(remembered, project.id, repoPaths) : []
  const remember = (projectId: string, paths?: string[]) => {
    const next: CodeStartChoice = {
      projectId,
      repos: paths === undefined ? remembered.repos : { ...remembered.repos, [projectId]: paths },
    }
    saveCodeStart(bot.id, next)
    setHeld({ botId: bot.id, choice: next })
  }
  const toggleRepo = (path: string) => {
    if (!project) return
    const next = toggledRepo(repoPaths, selectedRepos, path)
    remember(project.id, next)
    if (!next.length) tell("Select a repository to start a session.", "warning")
  }
  const starter = useThreadStart({
    botName: bot.name,
    botId: bot.id,
    connection,
    fixedCode: true,
    talkInPlace: Boolean(newSession),
    onActivate: newSession ? undefined : onNewSession,
    autoFocus: Boolean(newSession),
    scope: `${bot.id}:code`,
    shown: onScreen,
    tell,
    onNew: () => undefined,
    onStartWith: () => undefined,
    code: {
      projects: list.projects === undefined ? undefined : ready,
      project,
      failed: list.failed,
      onProject: (picked) => remember(picked.id),
      onProjects,
      repos: { list: projectRepos, selected: selectedRepos, onToggle: toggleRepo },
      blocked:
        (newSession || rememberedPaths !== undefined) && !selectedRepos.length
          ? "Select a repository to start a session."
          : undefined,
      onStart: (words, extra) => {
        setChip("all")
        if (project) {
          remember(project.id, selectedRepos)
          onStart(project.id, words, {
            ...extra,
            ...(newSession || rememberedPaths !== undefined
              ? { startRepos: selectedRepos }
              : {}),
          })
        }
      },
    },
  })
  const canStart = startsCode(info?.features)
  const canClose = has("closes") || has("close")
  const pickedChats = sessions.filter((c) => sel.has(c.id))
  const archive = (ids: string[]) =>
    sel.run(
      ids,
      async (keys) => {
        if (!profile) return keys
        const said = await archiveThreads(profile, keys, true)
        if (said) tell.error(said)
      },
      { failed: (n) => refusedWords(n, "archive", "session") },
    )
  const selectionBar = (
    <SelectionBar count={sel.picked.length} onDone={sel.clear}>
      <BarButton
        icon={CheckCheckIcon}
        label="Resolve"
        disabled={pickedChats.some((c) => typeof c.resolvedAt === "number")}
        onClick={() =>
          sel.run(sel.picked, (keys) => resolveThreads(keys), {
            failed: (n) => refusedWords(n, "resolve", "session"),
          })
        }
      />
      <BarButton
        icon={ArchiveIcon}
        label="Archive"
        disabled={!canClose}
        onClick={() => setArchiving(sel.picked)}
      />
    </SelectionBar>
  )
  const dock = sel.selecting ? selectionBar : canStart ? starter.dock : undefined
  const over = (
    <>
      {canStart && starter.over}
      {archiving && (
        <CodeArchiveConfirm
          count={archiving.length}
          onArchive={() => {
            archive(archiving)
            setArchiving(undefined)
          }}
          onCancel={() => setArchiving(undefined)}
        />
      )}
    </>
  )

  const updateWords = `Update ${updateTarget(info)} on ${bot.host} to start a code session.`
  return {
    body: newSession
      ? info && !canStart
        ? <p className="px-4 py-8 text-center text-muted-foreground">{updateWords}</p>
        : <StartEmpty bot={bot} repos={projectRepos} selected={selectedRepos} onToggle={toggleRepo} />
      : <SelectionScope value={sel}>{body}</SelectionScope>,
    dock, over, wide: newSession ? ("fill" as const) : ("scroll" as const),
    needs: board.needs.length, project,
  }
}

/** One lane of the board. A lane with nothing in it is left out: the lead line already counts it. */
// oxlint-disable-next-line react/only-export-components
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

/** The to-do lists of the sessions running now, for their cards' rings, read now and then. */
function useWorkingTodos(host: HostConnection | undefined, sessions: string[]) {
  const asked = [...sessions].sort().join("\n")
  const [held, setHeld] = useState<Record<string, Awaited<ReturnType<typeof readTodos>>>>({})
  useEffect(() => {
    if (!host || !asked) return
    const connection = { server: host.baseUrl, key: host.apiKey }
    const controller = new AbortController()
    const scanned = new Set<string>()
    const listOf = async (id: string) => {
      const newest = await readTodos(connection, id, controller.signal)
      if (newest) {
        scanned.add(id)
        return [id, newest] as const
      }
      if (scanned.has(id)) return [id, undefined] as const
      const older = await readTodos(connection, id, controller.signal, { allPages: true })
      scanned.add(id)
      return [id, older] as const
    }
    const read = () =>
      Promise.all(asked.split("\n").map(listOf)).then((pairs) => {
        if (controller.signal.aborted) return
        setHeld((was) => {
          const next = { ...was }
          for (const [id, list] of pairs) if (list !== undefined) next[id] = list
          return next
        })
      })
    void read()
    const timer = setInterval(() => void read(), TODOS_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [host, asked])
  return held as Record<string, NonNullable<Awaited<ReturnType<typeof readTodos>>> | undefined>
}
