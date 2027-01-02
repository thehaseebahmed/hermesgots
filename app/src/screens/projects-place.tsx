/**
 * Projects, with a real bot: the projects on its server as a gallery, and one project as a board of
 * its sessions, their pull requests and the GitHub issues ready for the bot. What the host can't do
 * yet stays hidden: the box that starts a session and To do's Start come with Code, the app never
 * merges a pull request, and meeting action items come with Meetings.
 *
 * Its reads are in `lib/projects-host.ts`, the lanes in `lib/project-board.ts`.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { EllipsisIcon, FolderGit2Icon, PlusIcon, UsersIcon } from "lucide-react"
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react"

import type { Bot } from "@/components/bots"
import type { Part } from "@/components/lineup-gather"
import { BackButton, PageSheet, PageTitle, PillButton, PageTopBar } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import {
  LaneCard,
  LaneColumn,
  MadeTile,
  NewProjectCard,
  ProjectCard,
  RepoChip,
} from "@/components/project-parts"
import { DONE_SHOWN, LANES, type Project } from "@/components/projects-data"
import { useDevice } from "@/components/responsive"
import {
  EditProjectSheet,
  FilesSheet,
  NewProjectSheet,
  ProjectBotsSheet,
  ProjectMenu,
  UsageSheet,
} from "@/components/project-sheets"
import { EmptyState, FilterChips, LeadParts, LetterCoin } from "@/components/work-marks"
import { Skeleton } from "@/components/skeleton"
import { db, type Conversation, type Profile } from "@/lib/db"
import { hostOriginUrl, profileSlugOf } from "@/lib/host-url"
import { hubBot } from "@/lib/hub-bots"
import { NO_RUNS, reasonText, useLiveRuns } from "@/lib/live-runs"
import { openLink } from "@/lib/open-link"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import {
  boardOf,
  cloningOf,
  coinOf,
  dayWords,
  flowOfBoard,
  isImage,
  labelColorsOf,
  lastLineOf,
  newestFiles,
  projectOrder,
  prsIn,
  reposOf,
  type Board,
  type BoardSession,
  type HostProject,
  type Lane,
  type ReadyIssue,
} from "@/lib/project-board"
import {
  PROJECT_FEATURES as F,
  addProjectRepo,
  createProject,
  deleteProject,
  readProjectLibrary,
  readReadyIssues,
  readSessionProgress,
  removeProjectRepo,
  retryProject,
  setProjectAgents,
  updateProject,
} from "@/lib/projects-host"
import { tell } from "@/lib/tell"
import { usePreviewer } from "@/screens/use-previewer"
import { isThread, titleOf } from "@/lib/threads"
import { NO_PROFILES } from "@/lib/host-stream"
import { useHostRead, useProjectList, useSessionPrsGroups } from "@/screens/host-reads"
import { cn } from "@/lib/utils"
import { useMinute } from "@/lib/use-minute"
import { useAllProfiles, useProfile } from "@/lib/shared-records"

type Sheet = "" | "new" | "edit" | "agents" | "files" | "usage" | "delete"

export interface ProjectsPlaceOptions {
  onScreen: boolean
  /** The project whose board is open, by id. */
  open?: string
  /** Opens a project's board, or the gallery. */
  onOpen: (id?: string) => void
  /** The page the board's Back control names. */
  backTo?: string
  /** Opens one of the bot's chats: a session on the board. */
  onThread: (chatId: string, botId?: string) => void
  onBack: () => void
  onSearch: () => void
  /** The page sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
  /** Lineup shows this bot's projects among every bot's, so each card names its bots. */
  lineup?: boolean
}

/** This bot's projects for Lineup's page, which draws every bot's together. */
export interface ProjectsBoard {
  able: boolean
  settled: boolean
  cards: (Part & { archived: boolean; pinned: boolean; needs: boolean; working: number })[]
  /** Another bot on its host sees the same projects. */
  shared: boolean
  host?: HostConnection
  github: boolean
  /** Makes a project here, and says whether the host took it. */
  create: (fields: Parameters<typeof createProject>[1]) => Promise<boolean>
}

export function useProjectsPlace(bot: Bot, bots: Bot[], options: ProjectsPlaceOptions) {
  const { onScreen, open, onOpen, onThread, onBack, onSearch, backTo, homeRow, lineup } = options
  const phone = useDevice() === "phone"
  const profile = useProfile(bot.id)
  const profileRows = useAllProfiles()
  const baseUrl = onScreen ? profile?.baseUrl : undefined
  const apiKey = onScreen ? profile?.apiKey : undefined
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const info = usePluginInfo(host)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const origin = profile ? hostOriginUrl(profile.baseUrl) : undefined
  // The bots on this host: the one open and its siblings paired on this device.
  const hostProfiles = useMemo(() => {
    const rows = (profileRows ?? []).filter(
      (row) => profile !== undefined && hostOriginUrl(row.baseUrl) === origin,
    )
    if (profile && !rows.some((row) => row.id === profile.id)) rows.push(profile)
    return rows
  }, [profileRows, profile, origin])
  const hostIds = useMemo(() => hostProfiles.map((row) => row.id), [hostProfiles])
  const hostConnections = useMemo(() => {
    const map = new Map<string, HostConnection>()
    for (const row of hostProfiles) {
      if (typeof row.baseUrl === "string" && row.apiKey !== undefined)
        map.set(row.id, { baseUrl: row.baseUrl, apiKey: row.apiKey })
    }
    return map
  }, [hostProfiles])
  // The host names agents by profile; the device knows the bots those profiles are, on this host.
  const agentNames = useMemo(() => {
    const names = new Map<string, string>()
    for (const row of hostProfiles) names.set(profileSlugOf(row), row.name)
    return names
  }, [hostProfiles])
  const hostBots = useMemo(
    () =>
      hostProfiles.map((row) => ({
        agent: profileSlugOf(row),
        bot: bots.find((one) => one.id === row.id) ?? hubBot(row),
      })),
    [hostProfiles, bots],
  )
  const attachedProfilesOf = (p: HostProject): Profile[] => {
    if (!p.agents) return profile ? [profile] : []
    const wanted = new Set(p.agents)
    const rows = hostProfiles.filter((row) => wanted.has(profileSlugOf(row)))
    if (profile && !rows.some((row) => row.id === profile.id)) rows.push(profile)
    return rows
  }

  const attachedOf = (p: HostProject): string[] | undefined =>
    p.agents?.length && (lineup || p.agents.length > 1)
      ? p.agents.map((agent) => agentNames.get(agent) ?? agent)
      : lineup && !p.agents
        ? hostProfiles.map((row) => row.name)
        : undefined

  const list = useProjectList(host, has(F.list), bot.id, profile)
  const hostKey = hostIds.join("|")
  const chats = useLiveQuery(
    () => (hostIds.length ? db.conversations.where("profileId").anyOf(hostIds).toArray() : []),
    [hostKey],
  )
  const sessions = useMemo(
    () =>
      (chats ?? []).filter((c) => isThread(c) && typeof c.projectId === "string" && !c.archived),
    [chats],
  )
  const watched = useMemo(() => (onScreen ? hostProfiles : NO_PROFILES), [onScreen, hostProfiles])
  const runsByProfile = useLiveRuns(watched)
  const now = useMinute()
  const prGroups = useMemo(() => {
    const by = new Map<string, Conversation[]>()
    for (const c of sessions) {
      const list = by.get(c.profileId) ?? []
      list.push(c)
      by.set(c.profileId, list)
    }
    return [...by.entries()].flatMap(([id, list]) => {
      const connection = hostConnections.get(id)
      const row = hostProfiles.find((one) => one.id === id)
      return connection
        ? [{ host: connection, sessions: list, ...(row ? { profile: row } : {}) }]
        : []
    })
  }, [sessions, hostConnections, hostProfiles])
  const prRead = useSessionPrsGroups(prGroups, has(F.prs), now)

  const [filter, setFilter] = useState<"all" | "archived">("all")
  const [allDone, setAllDone] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const [sheet, setSheet] = useState<Sheet>("")
  const [busy, setBusy] = useState(false)

  const when = (at: number) => dayWords(at, now)
  const projectSessions = useMemo(
    () => sessions.filter((c) => c.projectId === open).map((c) => c.hermesSessionId),
    [sessions, open],
  )
  const progressBySession = useSessionProgress(host, projectSessions)
  const others = bots.filter((b) => b.id !== bot.id && b.host === bot.host)
  // A host that attaches projects to named agents shares nothing host-wide: each card says whose
  // project it is. An older host shares every project with every bot on it, as this line says.
  const seeToo =
    others.length && !has(F.agents)
      ? `${namesOf(others)} ${others.length === 1 ? "sees" : "see"} these too`
      : ""

  const sessionsIn = (project: HostProject): BoardSession[] => {
    const attached = new Set(attachedProfilesOf(project).map((row) => row.id))
    return sessions
      .filter((c) => c.projectId === project.id && attached.has(c.profileId))
      .map((c) => {
        const id = c.hermesSessionId
        const runs = runsByProfile.get(c.profileId) ?? NO_RUNS
        const wait = runs.waiting[id]
        const helpers = runs.subagents[id] ?? 0
        const jobs = runs.jobs[id]?.length ?? 0
        const task =
          c.task && typeof c.task === "object" ? (c.task as Record<string, unknown>) : undefined
        const issueNumber =
          typeof task?.number === "number" && Number.isInteger(task.number)
            ? task.number
            : undefined
        const labels = Array.isArray(task?.labels)
          ? task.labels.filter((label): label is string => typeof label === "string")
          : undefined
        const labelColors = labelColorsOf(task?.label_colors)
        const tasks = progressBySession[id]
        return {
          id: c.id,
          title: titleOf(c),
          bot: c.profileId,
          ...(issueNumber ? { issueNumber } : {}),
          ...(labels?.length ? { labels } : {}),
          ...(labelColors ? { labelColors } : {}),
          ...(tasks ? { tasks } : {}),
          at: c.updatedAt,
          resolvedAt: typeof c.resolvedAt === "number" ? c.resolvedAt : undefined,
          wait: wait ? { kind: wait.kind, text: reasonText(wait) } : undefined,
          running: runs.running.has(id) || helpers > 0 || jobs > 0,
          helpers,
          jobs,
          prs: prRead.forSession(hostConnections.get(c.profileId)?.baseUrl, id) ?? prsIn(c.prs),
        }
      })
  }

  const projects = list.projects
  const shown = (projects ?? [])
    .filter((p) => p.archived === (filter === "archived"))
    .sort(projectOrder)
  const archivedCount = (projects ?? []).filter((p) => p.archived).length
  const current = open ? projects?.find((p) => p.id === open) : undefined
  const currentAgents = current ? attachedOf(current) : undefined

  // A project gone from the host, deleted on another device, closes its board.
  const lost = Boolean(open && projects && !current)
  const close = useEffectEvent(() => onOpen(undefined))
  useEffect(() => {
    if (lost) close()
  }, [lost])

  const issues = useHostRead(host, {
    offered: has(F.issues) && Boolean(current) && current?.status === "ready",
    read: (h, signal) => readReadyIssues(h, current!.id, signal),
    key: `issues:${bot.id}:${current?.id}`,
    cache: { kind: "project-issues", item: current?.id ?? "" },
    profile,
    kinds: ["projects", "session"],
  })
  const library = useHostRead(host, {
    offered: has(F.library) && Boolean(current) && current?.status === "ready",
    read: (h, signal) => readProjectLibrary(h, current!.id, signal),
    key: `library:${bot.id}:${current?.id}`,
    cache: { kind: "project-library", item: current?.id ?? "" },
    profile,
    kinds: ["projects", "session"],
  })
  const preview = usePreviewer({ host, hostName: bot.host, others: "Same folder" })

  const boardFor = (p: HostProject, withIssues?: { ready: ReadyIssue[]; blocked: ReadyIssue[] }) =>
    boardOf({
      sessions: sessionsIn(p),
      issues: withIssues,
      now,
      when,
      botName: bot.name,
    })

  const cardOf = (p: HostProject, board: Board): Project => {
    const coin = coinOf(p.id)
    const agents = attachedOf(p)
    return {
      id: p.id,
      name: p.name,
      goal: p.description ?? "",
      ...coin,
      repos: reposOf(p),
      ...(agents ? { agents } : {}),
      who: bot.id,
      needs: board.needs.length > 0,
      archived: p.archived,
      flow: flowOfBoard(board),
      ...lastLineOf(p, board, now),
    }
  }

  /** A write to the host; its refusal in the host's own words. */
  const write = async (run: () => Promise<unknown>) => {
    if (!host || busy) return false
    setBusy(true)
    try {
      await run()
      return true
    } catch (error) {
      tell(
        error instanceof Error && error.message ? error.message : `Couldn’t reach ${bot.host}`,
        "failure",
      )
      return false
    } finally {
      setBusy(false)
      list.reread()
    }
  }

  const openCard = (p: HostProject) => {
    if (p.status === "cloning") return tell("Still cloning. It opens once its repositories are in.")
    if (p.status === "failed")
      return void write(() => retryProject(host!, p.id))
    setAllDone(false)
    onOpen(p.id)
  }

  // The gallery.
  const needing = (projects ?? []).filter((p) => !p.archived && boardFor(p).needs.length > 0).length
  const working = (projects ?? [])
    .filter((p) => !p.archived)
    .reduce((n, p) => n + boardFor(p).working.filter((c) => !c.faded).length, 0)
  const lead: { t: string; tone?: "info" | "green" }[] = []
  if (needing)
    lead.push({
      t: `${needing} ${needing === 1 ? "project needs" : "projects need"} you`,
      tone: "info",
    })
  if (working) {
    if (lead.length) lead.push({ t: ", " })
    lead.push({ t: `${working} ${working === 1 ? "session" : "sessions"} working`, tone: "green" })
  }
  // A Gots CLI host (it names its runtime) adds folders already on its computer, from `gots project
  // add`, rather than cloning repositories, so the New project sheet isn't offered there.
  const canMake = has(F.list) && !info?.runtime
  const empty = projects !== undefined && projects.length === 0

  const title = (
    <PageTitle
      title="Projects"
      sub={
        info && !has(F.list)
          ? `The Gots plugin on ${bot.host} has no projects yet. Update it to use them.`
          : list.failed && !projects
            ? `Couldn’t reach ${bot.host}`
            : projects && (
                <>
                  <LeadParts
                    parts={
                      empty
                        ? [{ t: "Nothing here yet" }]
                        : filter === "archived"
                          ? [{ t: `${archivedCount} archived. Open one to bring it back.` }]
                          : lead.length
                            ? lead
                            : [{ t: "Nothing needs you" }]
                    }
                  />
                  {!empty && seeToo && ` · ${seeToo}`}
                </>
              )
      }
    />
  )

  const projectCard = (p: HostProject) => {
    const cloning = cloningOf(p)
    const agentBots = p.agents
      ? p.agents.flatMap((agent) => {
          const attached = hostBots.find((one) => one.agent === agent)?.bot
          return attached ? [attached] : []
        })
      : lineup
        ? hostBots.map((one) => one.bot)
        : undefined
    return (
      <ProjectCard
        key={p.id}
        project={cardOf(p, boardFor(p))}
        agentBots={agentBots}
        pinned={Boolean(p.pinnedAt)}
        cloning={cloning && { ...cloning, last: `Made on ${bot.host}` }}
        onOpen={() => openCard(p)}
        onCancel={() => void write(() => deleteProject(host!, p.id))}
      />
    )
  }

  const gallery = (
    <div
      className={cn(
        "flex flex-col gap-5",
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
      {!projects && !list.failed && (info === undefined || canMake) && (
        <Skeleton label="Reading projects…" />
      )}
      {projects && !empty && archivedCount > 0 && (
        <FilterChips
          label="Which projects"
          value={filter}
          onChange={setFilter}
          items={[
            { key: "all" as const, name: "All", count: projects.length - archivedCount },
            { key: "archived" as const, name: "Archived", count: archivedCount },
          ]}
        />
      )}
      {empty ? (
        <EmptyState
          icon={<FolderGit2Icon />}
          className="pt-16"
          action={
            canMake && (
              <PillButton dark size={48} className="px-6 text-base" onClick={() => setSheet("new")}>
                New project
              </PillButton>
            )
          }
        >
          Give {bot.name} something to build. A project is a folder or GitHub repository that{" "}
          {bot.name} works in.
        </EmptyState>
      ) : (
        projects && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {shown.map(projectCard)}
            {!phone && canMake && filter === "all" && (
              <NewProjectCard onClick={() => setSheet("new")} />
            )}
          </div>
        )
      )}
    </div>
  )

  // The board.
  const board = current && boardFor(current, issues.value)
  const files = library.value ?? []
  const fileCount = files.reduce((n, f) => n + f.files.length, 0)

  const lanes: {
    key: Lane
    name: string
    dot: string
    tone?: (typeof LANES)[number]["tone"]
    empty: string
  }[] = LANES.map((l) => ({
    ...l,
    empty:
      l.key === "working"
        ? "Nothing is running"
        : l.key === "todo"
          ? has(F.issues)
            ? `GitHub issues ready for ${bot.name} show here`
            : "To-dos need a newer Gots plugin"
          : l.empty,
  }))

  const boardBody = current && board && (
    <div
      className={cn(
        "relative flex flex-col",
        phone ? "gap-4 pb-4" : "min-h-0 flex-1 gap-5 px-7 pt-5",
      )}
    >
      <div className={cn("flex items-center", phone && "pt-1")}>
        <BackButton to={backTo ?? "Projects"} onClick={() => onOpen(undefined)} />
        <span className="flex-1" />
        <button
          ref={menuButton}
          type="button"
          aria-label="Project options"
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
          className="inline-flex size-11 items-center justify-center rounded-full bg-muted hover:bg-accent"
        >
          <EllipsisIcon aria-hidden className="size-5" />
        </button>
      </div>
      <div className={cn("flex gap-4", phone ? "flex-col" : "items-end justify-between")}>
        <div className="flex min-w-0 flex-col gap-3">
          <button
            type="button"
            aria-label={`Edit ${current.name}`}
            onClick={() => setSheet("edit")}
            className="-m-1 flex items-center gap-3 rounded-2xl p-1 text-left hover:bg-accent"
          >
            <LetterCoin {...coinOf(current.id)} letter={current.name[0]} size={phone ? 48 : 52} />
            <span className="min-w-0">
              <span
                className={cn(
                  "block truncate font-semibold",
                  phone ? "text-[28px]" : "text-[30px]",
                )}
              >
                {current.name}
              </span>
              {current.description && (
                <span className="block text-muted-foreground">{current.description}</span>
              )}
            </span>
          </button>
          {currentAgents &&
            (has(F.agents) ? (
              <button
                type="button"
                aria-label={`Project bots: ${currentAgents.join(", ")}`}
                onClick={() => setSheet("agents")}
                className="-mx-1 flex items-center gap-1.5 self-start rounded-xl px-1 py-0.5 text-sm text-muted-foreground hover:bg-accent"
              >
                <UsersIcon aria-hidden className="size-4 shrink-0" />
                <span className="sr-only">Agents: </span>
                <span className="truncate">{currentAgents.join(", ")}</span>
              </button>
            ) : (
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <UsersIcon aria-hidden className="size-4 shrink-0" />
                <span className="sr-only">Agents: </span>
                <span className="truncate">{currentAgents.join(", ")}</span>
              </span>
            ))}
          {reposOf(current).length > 0 && (
            <div
              role="group"
              aria-label="Repositories"
              className={cn("flex gap-2 overflow-x-auto pb-1", phone && "-mx-4 px-4")}
            >
              {reposOf(current).map(([repo, branch]) => (
                <RepoChip key={repo} repo={repo} branch={branch || undefined} />
              ))}
            </div>
          )}
        </div>
        {fileCount > 0 && (
          <div className="flex flex-col gap-2">
            <span className="flex items-center justify-between gap-6 text-sm">
              <span className="font-semibold">Made lately</span>
              <button
                type="button"
                onClick={() => setSheet("files")}
                className="-mr-2 inline-flex min-h-11 items-center px-2 font-medium whitespace-nowrap text-info-ink hover:underline"
              >
                All {fileCount} {fileCount === 1 ? "file" : "files"}
              </button>
            </span>
            <div className="flex gap-2.5">
              {newestFiles(files, 3).map((f) => (
                <MadeTile
                  key={f.path}
                  name={f.name}
                  image={isImage(f.name)}
                  width={phone ? 114 : 100}
                  onOpen={has(F.media) ? () => openFile(f.path) : undefined}
                />
              ))}
            </div>
          </div>
        )}
      </div>
      {/* On a phone the lanes sit side by side, one to a screen, with the next one peeking in. */}
      <div
        className={cn(
          phone
            ? "-mx-4 flex snap-x snap-mandatory scroll-px-4 items-start gap-3 overflow-x-auto px-4 pb-1"
            : "grid min-h-0 flex-1 grid-cols-4 gap-3 pb-4",
        )}
      >
        {lanes.map((l) => {
          const cards =
            l.key === "done" && !allDone ? board.done.slice(0, DONE_SHOWN) : board[l.key]
          return (
            <LaneColumn
              key={l.key}
              name={l.name}
              dot={l.dot}
              tone={l.tone}
              count={board[l.key].length}
              scroll={!phone}
              className={
                phone ? "w-[calc(100%-2.25rem)] shrink-0 snap-start snap-always" : undefined
              }
              empty={board[l.key].length ? undefined : l.empty}
              more={
                l.key === "done" && board.done.length > DONE_SHOWN ? (
                  <button
                    type="button"
                    aria-expanded={allDone}
                    onClick={() => setAllDone(!allDone)}
                    className="h-11 rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
                  >
                    {allDone ? "Show less" : "Show more"}
                  </button>
                ) : undefined
              }
            >
              {cards.map((c) => (
                <LaneCard
                  key={c.id}
                  card={c}
                  bot={
                    c.who
                      ? hostBots.find((entry) => entry.bot.id === c.who)?.bot
                      : undefined
                  }
                  onOpen={
                    c.session
                      ? () => onThread(c.session!, c.who)
                      : c.url
                        ? () => openLink(c.url!)
                        : undefined
                  }
                />
              ))}
            </LaneColumn>
          )
        })}
      </div>
    </div>
  )

  /** Opens a library file in the Previewer, beside the others in its folder. */
  function openFile(path: string) {
    const folder = files.find((g) => g.files.some((f) => f.path === path))
    if (!folder) return
    preview.open(
      folder.files.map((f) => ({
        path: f.path,
        name: f.name,
        at: f.at,
        where: folder.name,
        from: bot.name,
      })),
      folder.files.findIndex((f) => f.path === path),
    )
  }

  // A board opened by its address before the projects are read: the way back, and while the read
  // fails, what failed and Try again, as the gallery says it.
  const boardWait = (
    <div className={cn("flex flex-col", phone ? "gap-4 pb-4" : "gap-5 px-7 pt-5")}>
      <div className={cn("flex items-center", phone && "pt-1")}>
        <BackButton to={backTo ?? "Projects"} onClick={() => onOpen(undefined)} />
      </div>
      {list.failed && !projects && (
        <>
          <p className="text-[15px] text-muted-foreground">Couldn’t reach {bot.host}</p>
          <div>
            <PillButton size={44} onClick={list.reread}>
              Try again
            </PillButton>
          </div>
        </>
      )}
    </div>
  )

  const body = <>{open ? (boardBody ?? boardWait) : gallery}</>

  const dock =
    phone && !open && canMake && projects && !empty ? (
      <div className="flex justify-end">
        <PillButton
          dark
          size={48}
          className="px-5 text-base shadow-lg"
          onClick={() => setSheet("new")}
        >
          <PlusIcon aria-hidden className="size-5" />
          New project
        </PillButton>
      </div>
    ) : undefined

  const closeSheet = () => setSheet("")
  const over = (
    <Presence>
      {menu && current && (
        <ProjectMenu
          key="menu"
          name={current.name}
          anchor={menuButton}
          pinned={Boolean(current.pinnedAt)}
          archived={current.archived}
          usage={has(F.usage)}
          agents={has(F.agents)}
          onClose={() => setMenu(false)}
          onPick={(id) => {
            setMenu(false)
            switch (id) {
              case "usage":
              case "edit":
              case "agents":
              case "delete":
                setSheet(id)
                return
              case "pin":
                void write(() => updateProject(host!, current.id, { pinned: !current.pinnedAt }))
                return
              case "archive":
                void write(() =>
                  updateProject(host!, current.id, { archived: !current.archived }),
                )
            }
          }}
        />
      )}
      {sheet === "new" && host && (
        <NewProjectSheet
          key="new"
          bot={bot}
          seeToo={seeToo ? `${namesOf(others)} will see it too` : ""}
          host={host}
          github={has(F.github)}
          onClose={closeSheet}
          onCreate={async (fields) => {
            const made = await write(() => createProject(host, fields))
            if (made) {
              setFilter("all")
              closeSheet()
            }
          }}
        />
      )}
      {sheet === "edit" && current && host && (
        <EditProjectSheet
          key="edit"
          bot={bot}
          project={current}
          host={host}
          canRepos={has(F.repos) && has(F.github)}
          onClose={closeSheet}
          onSave={async (fields, add, remove) => {
            const saved = await write(async () => {
              if (
                fields.name !== current.name ||
                fields.description !== (current.description ?? "")
              )
                await updateProject(host, current.id, fields)
              for (const repo of remove) await removeProjectRepo(host, current.id, repo)
              for (const repo of add) await addProjectRepo(host, current.id, repo)
            })
            if (saved) closeSheet()
          }}
        />
      )}
      {sheet === "agents" && current && host && has(F.agents) && (
        <ProjectBotsSheet
          key="agents"
          project={current}
          bots={hostBots}
          onClose={closeSheet}
          onSave={async (agents) => {
            const saved = await write(() => setProjectAgents(host, current.id, agents))
            if (saved) closeSheet()
          }}
        />
      )}
      {sheet === "delete" && current && (
        <PageSheet key="delete" title={`Delete “${current.name}”?`} onClose={closeSheet}>
          <p className="text-muted-foreground">
            {bot.name} forgets the project. Its folders stay on {bot.host}, and its repositories on
            GitHub stay as they are.
          </p>
          <div className="flex gap-2">
            <PillButton
              size={44}
              danger
              className="flex-1"
              disabled={busy}
              onClick={() =>
                void write(() => deleteProject(host!, current.id)).then(
                  (gone) => {
                    if (!gone) return
                    closeSheet()
                    onOpen(undefined)
                  },
                )
              }
            >
              Delete
            </PillButton>
            <PillButton size={44} className="flex-1" onClick={closeSheet}>
              Keep it
            </PillButton>
          </div>
        </PageSheet>
      )}
      {sheet === "files" && current && (
        <FilesSheet
          key="files"
          name={current.name}
          folders={files}
          now={now}
          onOpen={has(F.media) ? (path) => openFile(path) : undefined}
          onClose={closeSheet}
        />
      )}
      {sheet === "usage" && current && host && (
        <UsageSheet key="usage" project={current} host={host} onClose={closeSheet} />
      )}
    </Presence>
  )

  const handOn = (): ProjectsBoard => ({
    able: Boolean(host) && canMake,
    settled:
      projects !== undefined || list.failed || info === null || (info !== undefined && !canMake),
    cards: (projects ?? []).map((p) => {
      const b = boardFor(p)
      return {
        key: p.id,
        at: p.lastActiveAt ?? p.createdAt,
        node: projectCard(p),
        archived: p.archived,
        pinned: Boolean(p.pinnedAt),
        needs: !p.archived && b.needs.length > 0,
        working: p.archived ? 0 : b.working.filter((c) => !c.faded).length,
      }
    }),
    shared: Boolean(seeToo),
    host,
    github: has(F.github),
    create: async (fields) => (host ? await write(() => createProject(host, fields)) : false),
  })

  return {
    handOn,
    body,
    over: (
      <>
        {over}
        {preview.node}
      </>
    ),
    dock,
    wide: (open ? "fill" : "scroll") as "fill" | "scroll",
  }
}

/** How far each named session's to-do list has got, refreshed while the board is open. */
function useSessionProgress(host: HostConnection | undefined, sessions: string[]) {
  const asked = [...sessions].sort().join("\n")
  const [held, setHeld] = useState<Record<string, { done: number; total: number }>>({})
  useEffect(() => {
    if (!host || !asked) return
    const controller = new AbortController()
    const read = () =>
      Promise.all(
        asked.split("\n").map(async (id) => {
          const progress = await readSessionProgress(host, id, controller.signal).catch(
            () => undefined,
          )
          return [id, progress] as const
        }),
      ).then((pairs) => {
        if (controller.signal.aborted) return
        setHeld((was) => {
          const next = { ...was }
          for (const [id, progress] of pairs) {
            if (progress) next[id] = progress
            else delete next[id]
          }
          return next
        })
      })
    void read()
    const timer = setInterval(() => void read(), 30_000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [host, asked])
  return held
}

/** "Scout", "Scout and Atlas", "Scout, Atlas and Kit". */
function namesOf(bots: Bot[]) {
  const names = bots.map((b) => b.name)
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]
}
