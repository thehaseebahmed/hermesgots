/**
 * Code in Lineup: every bot's coding sessions in the bands Code sorts one bot's into, each row wearing
 * its bot's face, and a box that starts one in a project. The project comes first and says which bots
 * can take it, so the send button offers only those. A session opens in its own bot's Code.
 */
import { ArchiveIcon, CheckCheckIcon, CodeXmlIcon } from "lucide-react"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"

import { stepsOf } from "@/chat-next/todos"
import type { Bot } from "@/components/bots"
import { allAway, LineupPage, LineupSub, liveParts, useFaceChoice } from "@/components/lineup-parts"
import { PageTitle, SectionHead } from "@/components/page-frame"
import { CodeArchiveConfirm } from "@/components/code-archive-confirm"
import { WorkingRow } from "@/components/code-parts"
import { BarButton, SelectionBar, SelectionScope, useSelection } from "@/components/selection"
import { NearRows } from "@/components/near-rows"
import { ThreadRow } from "@/components/thread-row"
import { useThreadStart, type ThreadsSend } from "@/components/thread-start"
import { threadRowHeight, type Thread, type ThreadState } from "@/components/threads-data"
import { EmptyState, FilterChips, GREEN_FILL } from "@/components/work-marks"
import type { Conversation, Profile } from "@/lib/db"
import { equal } from "@/lib/equal"
import { hostOriginUrl } from "@/lib/host-url"
import { chosenRepos, readCodeStart, saveCodeStart, toggleRepo } from "@/lib/code-start-choice"
import { NO_RUNS } from "@/lib/live-runs"
import { unreadOf } from "@/lib/attention"
import { prsIn, sessionRepos, startable, type HostProject } from "@/lib/project-board"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { PROJECT_FEATURES as F } from "@/lib/projects-host"
import { branchOf } from "@/lib/session-host"
import {
  atWork,
  codeBoardOf,
  DONE_FIRST,
  DONE_PAGE,
  needFailed,
  needWords,
  startsCode,
  workingStep,
  type CodeCard,
  type CodeSession,
} from "@/lib/session-work"
import { byBot, pickKey, refusedWords } from "@/lib/selection"
import { tell } from "@/lib/tell"
import { archiveThreads, resolveThreads } from "@/lib/thread-marks"
import { isThread, titleOf, whenOf } from "@/lib/threads"
import { readLocal, writeLocal } from "@/lib/local"
import { useMinute } from "@/lib/use-minute"
import type { LineupWork } from "@/lib/use-lineup-work"
import {
  keptProjectList,
  useProjectList,
  useSessionPrsGroups,
  useWorkingTodos,
} from "@/screens/host-reads"

const PROJECT_KEY = "lineup-project"
const FILTER_KEY = "lineup-code-project-filter"

/** One project as Lineup's picker has it: two bots on one host share it, so it names both. */
interface LineupProject {
  id: string
  name: string
  /** The project as each bot's own host answered it, by the bot's id. */
  by: Map<string, HostProject>
}

/** What one bot's host said about its projects. */
interface ProjectsRead {
  projects?: HostProject[]
  failed: boolean
  prs: boolean
  starts: boolean
}

export function useLineupCode(
  bots: Bot[],
  profiles: Profile[],
  work: LineupWork,
  {
    onScreen,
    top,
    autoFocus,
    onOpen,
    onStart,
    onProjects,
  }: {
    onScreen: boolean
    top: (title: ReactNode) => ReactNode
    autoFocus?: boolean
    onOpen: (chat: Conversation) => void
    onStart: (
      bot: Bot,
      projectId: string,
      words: string,
      extra: ThreadsSend & { startRepos?: string[] },
    ) => void
    onProjects: () => void
  },
) {
  const now = useMinute()
  const [reads, setReads] = useState<Record<string, ProjectsRead>>(() => {
    const seeded: Record<string, ProjectsRead> = {}
    for (const p of profiles) {
      const projects = keptProjectList({ baseUrl: p.baseUrl, apiKey: p.apiKey }, `code:${p.id}`)
      if (projects) seeded[p.id] = { projects, failed: false, prs: false, starts: false }
    }
    return seeded
  })
  const onRead = useCallback((id: string, read: ProjectsRead) => {
    setReads((was) => (equal(was[id], read) ? was : { ...was, [id]: read }))
  }, [])

  const sessions = useMemo(
    () =>
      work.chats.filter(
        (c) =>
          isThread(c) &&
          typeof c.projectId === "string" &&
          !c.archived &&
          bots.some((b) => b.id === c.profileId),
      ),
    [work.chats, bots],
  )
  const groups = useMemo(
    () =>
      onScreen
        ? profiles
            .filter((p) => reads[p.id]?.prs)
            .map((p) => ({
              host: { baseUrl: p.baseUrl, apiKey: p.apiKey },
              sessions: sessions.filter((c) => c.profileId === p.id),
              profile: p,
            }))
        : [],
    [onScreen, profiles, reads, sessions],
  )
  const prs = useSessionPrsGroups(groups, onScreen, now)
  const todos = useWorkingTodos(
    onScreen
      ? profiles
          .filter((p) => bots.find((b) => b.id === p.id)?.presence !== "offline")
          .map((p) => ({
            host: { baseUrl: p.baseUrl, apiKey: p.apiKey },
            sessions: sessions
              .filter((c) => c.profileId === p.id)
              .map((c) => c.hermesSessionId)
              .filter((id) => atWork(work.runs.get(p.id) ?? NO_RUNS, id)),
            profile: p,
          }))
      : [],
  )

  const projects = useMemo(() => {
    const all = new Map<string, LineupProject>()
    for (const p of profiles)
      for (const project of reads[p.id]?.projects ?? []) {
        const id = `${hostOriginUrl(p.baseUrl)}\n${project.id}`
        const kept = all.get(id) ?? { id, name: project.name, by: new Map() }
        kept.by.set(p.id, project)
        all.set(id, kept)
      }
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [profiles, reads])
  const nameOf = (c: Conversation) =>
    reads[c.profileId]?.projects?.find((p) => p.id === c.projectId)?.name ?? "A project"

  const cards: CodeSession[] = sessions.map((c) => {
    const runs = work.runs.get(c.profileId) ?? NO_RUNS
    const session = c.hermesSessionId
    const away = bots.find((b) => b.id === c.profileId)?.presence === "offline"
    const helpers = away ? 0 : (runs.subagents[session] ?? 0)
    const jobs = away ? 0 : (runs.jobs[session]?.length ?? 0)
    return {
      id: c.id,
      session,
      title: titleOf(c),
      project: nameOf(c),
      branch: branchOf(c),
      at: c.updatedAt,
      resolvedAt: typeof c.resolvedAt === "number" ? c.resolvedAt : undefined,
      wait: away ? undefined : runs.waiting[session],
      running: !away && atWork(runs, session),
      unread: unreadOf(c, runs),
      helpers,
      jobs: away ? undefined : jobs,
      prs:
        prs.forSession(
          profiles.find((p) => p.id === c.profileId),
          session,
        ) ?? prsIn(c.prs),
      steps: stepsOf(todos[session]),
    }
  })
  const [chip, setChip] = useState(() => readLocal(FILTER_KEY) ?? "all")
  const chips = [...new Set(cards.map((c) => c.project))].sort()
  const chosen = chips.includes(chip) ? chip : "all"
  const board = codeBoardOf(
    cards.filter((c) => chosen === "all" || c.project === chosen),
    now,
  )
  const [doneShown, setDoneShown] = useState(DONE_FIRST)

  const byId = useMemo(() => new Map(sessions.map((c) => [c.id, c])), [sessions])
  const sel = useSelection(
    useMemo(() => sessions.map((c) => pickKey(c.profileId, c.id)), [sessions]),
    onScreen,
  )
  const [archiving, setArchiving] = useState<string[]>()
  const row = (card: CodeCard, state: ThreadState | undefined, line: string) => {
    const chat = byId.get(card.id)
    if (!chat) return null
    const thread: Thread = {
      id: card.id,
      kind: "session",
      title: card.title,
      line,
      ...(state === "waiting"
        ? { need: { project: card.project, words: needWords(card), failed: needFailed(card) } }
        : {}),
      when: whenOf(card.at, now),
      day: 0,
      state,
      unread: card.unread,
      bot: bots.find((b) => b.id === chat.profileId),
    }
    return (
      <ThreadRow
        key={card.id}
        thread={thread}
        onOpen={() => onOpen(chat)}
        pickKey={pickKey(chat.profileId, chat.id)}
      />
    )
  }

  const workingRow = (card: CodeCard) => {
    const chat = byId.get(card.id)
    return (
      chat && (
        <WorkingRow
          key={card.id}
          title={card.title}
          project={card.project}
          step={workingStep(card)}
          steps={card.steps}
          helpers={card.helpers}
          when={whenOf(card.at, now)}
          unread={card.unread}
          bot={bots.find((b) => b.id === chat.profileId)}
          onOpen={() => onOpen(chat)}
          pickKey={pickKey(chat.profileId, chat.id)}
        />
      )
    )
  }

  // The box: its project first, then the bots on that project.
  const ready = useMemo(
    () => projects.filter((p) => [...p.by.values()].some((one) => startable([one]).length > 0)),
    [projects],
  )
  const [picked, setPicked] = useState(() => readLocal(PROJECT_KEY) ?? undefined)
  const project = ready.find((p) => p.id === picked) ?? ready[0]
  const able = useMemo(
    () => bots.filter((b) => project?.by.has(b.id) && reads[b.id]?.starts),
    [bots, project, reads],
  )
  const choice = useFaceChoice(able)
  // One bot on the project leaves nothing to pick: Send is that bot from the first tap.
  const faces = able.length === 1 ? { ...choice, bot: able[0] } : choice
  const bot = faces.bot
  const profile = profiles.find((p) => p.id === bot?.id)
  // The repositories are the picked bot's project's, or its first bot's before a pick, and a toggle
  // is kept as each bot's own Code start keeps it, so Spotlight opens on the same choice.
  const [, setRepoSaves] = useState(0)
  const repoOwner = bot && project?.by.has(bot.id) ? bot.id : project?.by.keys().next().value
  const ownProject = repoOwner ? project?.by.get(repoOwner) : undefined
  const repoList = ownProject ? sessionRepos(ownProject) : []
  const repoPaths = repoList.map((one) => one.path)
  /** The repositories one bot starts this project in, and whether it ever chose them. */
  const reposOf = (id: string | undefined) => {
    const theirs = id === undefined ? undefined : project?.by.get(id)
    if (!id || !theirs) return { chosen: false, paths: [] }
    const kept = readCodeStart(id)
    const paths = sessionRepos(theirs).map((one) => one.path)
    return {
      chosen: kept.repos[theirs.id] !== undefined,
      paths: chosenRepos(kept, theirs.id, paths),
    }
  }
  const shown = reposOf(repoOwner)
  const selectedRepos = shown.paths
  const noRepos = shown.chosen && !selectedRepos.length
  const onToggleRepo = (path: string) => {
    if (!project) return
    const next = toggleRepo(repoPaths, selectedRepos, path)
    for (const [id, theirs] of project.by) {
      const kept = readCodeStart(id)
      saveCodeStart(id, { ...kept, repos: { ...kept.repos, [theirs.id]: next } })
    }
    setRepoSaves((n) => n + 1)
    if (!next.length) tell("Select a repository to start a session.", "warning")
  }
  const starter = useThreadStart({
    botName: bot?.name ?? "",
    botId: bot?.id,
    connection: profile && { server: profile.baseUrl, key: profile.apiKey },
    faces,
    fixedCode: true,
    talkInPlace: true,
    autoFocus,
    scope: "lineup:code",
    shown: onScreen,
    tell,
    onNew: () => undefined,
    code: {
      projects: Object.keys(reads).length ? ready.map(({ id, name }) => ({ id, name })) : undefined,
      failed: profiles.length > 0 && profiles.every((p) => reads[p.id]?.failed),
      project,
      onProject: (p) => {
        writeLocal(PROJECT_KEY, p.id)
        setPicked(p.id)
      },
      onProjects,
      repos: {
        list: repoList,
        selected: selectedRepos,
        onToggle: onToggleRepo,
        sameFor: (to) => equal(reposOf(to.id).paths, selectedRepos),
      },
      blocked: noRepos ? "Select a repository to start a session." : undefined,
      onStart: (words, extra, to) => {
        const theirs = to && project?.by.get(to.id)
        if (!to || !theirs) return
        const { chosen: picked, paths } = reposOf(to.id)
        onStart(to, theirs.id, words, {
          ...extra,
          ...(picked ? { startRepos: paths } : {}),
        })
      },
    },
  })

  const doneMore = board.resolved.length > doneShown
  const title = (
    <PageTitle
      title="Code"
      sub={
        <LineupSub
          bots={bots}
          parts={
            cards.length
              ? liveParts(board.needs.length, board.working.length)
              : [{ t: "No sessions yet" }]
          }
        />
      }
    />
  )
  const pickedChats = sessions.filter((c) => sel.has(pickKey(c.profileId, c.id)))
  /** Archives each bot's picked sessions on its own host, side by side. */
  const archive = (keys: string[]) =>
    sel.run(
      keys,
      async (all) => {
        const refused: string[] = []
        await Promise.all(
          [...byBot(all)].map(async ([botId, ids]) => {
            const profile = profiles.find((p) => p.id === botId)
            const said = profile ? await archiveThreads(profile, ids, true) : "gone"
            if (said) refused.push(...ids.map((id) => pickKey(botId, id)))
          }),
        )
        return refused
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
          sel.run(sel.picked, (keys) => resolveThreads([...byBot(keys).values()].flat()), {
            failed: (n) => refusedWords(n, "resolve", "session"),
          })
        }
      />
      <BarButton icon={ArchiveIcon} label="Archive" onClick={() => setArchiving(sel.picked)} />
    </SelectionBar>
  )
  const body = (
    <SelectionScope value={sel}>
      <LineupPage top={top(title)}>
        {chips.length > 1 && (
          <FilterChips
            label="Which project"
            value={chosen}
            onChange={(next) => {
              setChip(next)
              writeLocal(FILTER_KEY, next)
              setDoneShown(DONE_FIRST)
            }}
            items={[{ key: "all", name: "All" }, ...chips.map((name) => ({ key: name, name }))]}
          />
        )}
        {cards.length === 0 && !allAway(bots) && (
          <EmptyState icon={<CodeXmlIcon />} className="pt-16">
            Nothing is being built. Pick a project below and say what to change.
          </EmptyState>
        )}
        <Band name="Needs you" dot="bg-info" count={board.needs.length}>
          {board.needs.map((c) => row(c, "waiting", c.where))}
        </Band>
        <Band name="Working" dot={GREEN_FILL} count={board.working.length}>
          {board.working.map(workingRow)}
        </Band>
        <Band name="Ready" dot={GREEN_FILL} count={board.ready.length}>
          {board.ready.map((c) => row(c, "ready", c.where))}
        </Band>
        <Band name="Idle" dot="bg-muted-foreground/60" count={board.resting.length}>
          <NearRows
            rows={board.resting}
            row={(c) => row(c, undefined, c.where)}
            height={() => threadRowHeight({})}
            gap={2}
            className="flex flex-col gap-0.5"
          />
        </Band>
        <Band name="Done" dot="bg-muted-foreground/60" count={board.resolved.length}>
          {board.resolved.slice(0, doneShown).map((c) => row(c, undefined, c.where))}
          {doneMore && (
            <button
              type="button"
              onClick={() => setDoneShown((n) => n + DONE_PAGE)}
              className="mx-auto h-11 rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
            >
              Show more
            </button>
          )}
        </Band>
      </LineupPage>
    </SelectionScope>
  )
  return {
    body,
    dock: sel.selecting ? selectionBar : able.length > 0 ? starter.dock : undefined,
    over: (
      <>
        {starter.over}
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
    ),
    /** Draws nothing: each bot's host is asked by a part of its own, so one away holds up none. */
    readers: onScreen
      ? profiles.map((p) => <ProjectsReader key={p.id} profile={p} onRead={onRead} />)
      : null,
  }
}

// oxlint-disable-next-line react/only-export-components
function ProjectsReader({
  profile,
  onRead,
}: {
  profile: Profile
  onRead: (id: string, read: ProjectsRead) => void
}) {
  const { baseUrl, apiKey, id } = profile
  const host = useMemo<HostConnection>(() => ({ baseUrl, apiKey }), [baseUrl, apiKey])
  const info = usePluginInfo(host)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const { projects, failed } = useProjectList(host, has(F.list), `code:${id}`, profile)
  const prs = has(F.prs)
  const starts = startsCode(info?.features)
  // A host that can't answer at all has nothing more to wait for.
  const down = failed || info === null
  useEffect(() => {
    if (projects || down || info) onRead(id, { projects, failed: down, prs, starts })
  }, [id, projects, down, info, prs, starts, onRead])
  return null
}

// oxlint-disable-next-line react/only-export-components
function Band({
  name,
  dot,
  count,
  children,
}: {
  name: string
  dot: string
  count: number
  children: ReactNode
}) {
  if (!count) return null
  return (
    <section aria-label={name} className="flex flex-col gap-0.5">
      <SectionHead name={name} dot={dot} count={count} />
      {children}
    </section>
  )
}
