import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import {
  ArchiveIcon,
  ChartColumnIcon,
  FolderKanbanIcon,
  MoonStarIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react"
import { useLocation, useNavigate, useParams } from "react-router"

import { HOST_WORK_MS, PR_MS, SAFETY_MS } from "@/lib/freshness"
import { quietly } from "@/lib/report"
import { AfkPopup, AFK_FEATURE } from "@/components/afk"
import { BarMenu, archiveItem, pinItem, selectItem } from "@/components/chat/bar-menu"
import { ChatHeader } from "@/components/chat/chat-header"
import { ChatTitlePress } from "@/components/chat/chat-settings"
import { PR_GROUPS, OLDER_MERGES_NOTE } from "@/components/chat/pr-look"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { Fab } from "@/components/fab"
import { HeadMark } from "@/components/head-mark"
import { ItemGroup, RowList, SectionHeading } from "@/components/item-list"
import { PrRow } from "@/components/pr-row"
import { LibraryTab } from "@/components/library"
import { ListMore } from "@/components/list-more"
import { ProjectSettings } from "@/components/project-settings"
import { ProjectUsagePopup } from "@/components/project-usage"
import { SessionItem } from "@/components/session-row"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { stopMessage } from "@/lib/chat"
import { startBlocked, useSessionFollowUps, useSessionRows, type SessionRow } from "@/lib/code"
import { PROJECT_SECTIONS, sessionSections } from "@/lib/item-groups"
import { projectKey } from "@/lib/project-list"
import { closedSession } from "@/lib/session-work"
import {
  byNewestPr,
  db,
  deleteConversation,
  prKey,
  type Conversation,
  type Profile,
  type PullRequestRef,
} from "@/lib/db"
import { usePluginFeatureOn } from "@/lib/features"
import { useAfkShown } from "@/lib/use-afk-shown"
import { PAGE } from "@/lib/layout"
import { prInWindow } from "@/lib/pull-state"
import { cn } from "@/lib/utils"
import { useChanges, useLive } from "@/lib/live"
import { HOME_STATE, PROJECTS_STATE, type Lane } from "@/lib/lane"
import { setBackGuard } from "@/lib/native"
import { useNav } from "@/lib/nav"
import { useHomePane, useProjectsPane, useRememberOpened, type FeaturePane } from "@/lib/pane"
import { NEW_CHAT_PATH, landingOf } from "@/lib/list-screens"
import { useListScreensHidden } from "@/lib/use-list-screens-hidden"
import { usePoll } from "@/lib/poll"
import { deleteProject, retryProject, updateProject, type HermesProject } from "@/lib/hermes"
import { OPEN_TAB, PROJECT_TABS, openedTab, type ProjectTabId } from "@/lib/project-tab"
import { readProjects, useProjects, cloneLine, CLONE_FAILED, makingProject } from "@/lib/projects"
import { tell } from "@/lib/tell"
import { useSelection } from "@/lib/use-selection"
import { closedWithLivePrs, projectRepos, refreshHeldPrs } from "@/lib/workspace"
import { BackButton } from "@/components/back-button"
import { SelectionBar } from "@/components/selection-bar"

/**
 * How many of a project's closed sessions its panel draws before the reader asks for the next
 * page: Closed is the one section a project grows without bound, and a project a year old holds
 * more rows than a phone should draw at once.
 */
const CLOSED_PAGE = 50

/**
 * One Hermes Project: its goal and repos, then its tabs — its own sessions first, then its library
 * and its pull requests. Usage is not a tab: it is a read, and the "…" menu opens it in a sheet.
 * Beside the list of projects (see `useProjectsPane`) it is the item pane.
 */
export function ProjectPage() {
  const { profileId = "", projectId = "" } = useParams()
  const homePane = useHomePane()
  const projectsPane = useProjectsPane()
  const pane = projectsPane ?? homePane
  const beside = Boolean(pane)
  const { up } = useNav()
  const fromHome = Boolean((useLocation().state as { home?: boolean } | null)?.home)
  // The lane this project stands in, as the state its sessions' presses carry: Home's tree's where the
  // tree opened it, the Projects list's where that list stands beside it, and Code's own by default
  // where it stands alone (ADR 0236).
  const lane = fromHome ? HOME_STATE : projectsPane ? PROJECTS_STATE : undefined
  // Developer's **Hide Chat, Projects and Code**: with Projects' list hidden, a project's way out is
  // the tree, and its control names that (ADR 0240).
  const screensHidden = useListScreensHidden()
  const leave = useCallback(
    () => up(landingOf(fromHome ? "/" : "/projects", screensHidden)),
    [fromHome, screensHidden, up],
  )
  // Beside the list a project is the top-level screen, so the back press is the app's where nothing
  // stands behind it. The control above still steps to the list, wherever this screen was opened. The
  // guard itself is `ProjectView`'s, which is the screen the press belongs to and knows its panel's
  // selection too.
  const passed = (useLocation().state as { project?: HermesProject } | null)?.project
  const profile = useLiveQuery(() => db.profiles.get(profileId), [profileId])
  const baseUrl = profile?.baseUrl
  const apiKey = profile?.apiKey
  const server = useMemo(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const fetched = useProjects(server)?.find((p) => p.id === projectId)
  // The list hands the project over, so it shows at once; it's read again here regardless.
  const project = fetched ?? (passed?.id === projectId ? passed : undefined)
  useRememberOpened("projects", project ? `${profileId}/${projectId}` : undefined)
  // The screen below is keyed by the project it stands for: its tab and every sheet's open flag
  // belong to that project, so a project opened after another starts on Sessions with nothing
  // inherited from the one before.
  return (
    <ProjectView
      key={projectId}
      projectId={projectId}
      profile={profile}
      server={server}
      project={project}
      beside={beside}
      pane={pane}
      lane={lane}
      onLeave={leave}
      backLabel={fromHome || screensHidden ? "Back to Home" : "Back to Projects"}
    />
  )
}

/**
 * One project's screen — its bar, its strip, its panels and its sheets — rendered keyed by the
 * project's id (see `ProjectPage`), so every piece of state below is that project's own.
 */
function ProjectView({
  projectId,
  profile,
  server,
  project,
  beside,
  pane,
  lane,
  onLeave,
  backLabel,
}: {
  projectId: string
  profile: Profile | undefined
  server: { baseUrl: string; apiKey: string } | undefined
  project: HermesProject | undefined
  beside: boolean
  /** The pane this project stands in, where one holds it: what its sessions take the place of. */
  pane?: FeaturePane
  /**
   * The lane this project's press kept, as the state its sessions' presses carry: the tree's own where
   * Home opened the project, so a session lands beside the tree, with its row marked there, rather
   * than beside the Code list whose record holds it (ADR 0236).
   */
  lane?: Lane
  onLeave: () => void
  backLabel: string
}) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [afkOpen, setAfkOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  // The Sessions panel's selection, and the back press both it and the screen answer: a selection
  // standing takes the press first — it is the reader's own doing and is put away before the screen
  // steps away — and beside the list a project is the top-level screen, so the press is the app's
  // where nothing stands behind it. It lives here, keyed by the project, so a project opened after
  // another never inherits a pick made on the one before.
  const selection = useSelection()
  const { picking, clear } = selection
  const { back } = useNav()
  useEffect(() => {
    const guard = picking ? () => (clear(), true) : beside ? undefined : back()
    return guard ? setBackGuard(guard) : undefined
  }, [picking, clear, beside, back])
  // Every value the strip can hand back is narrowed by the one rule, so a tab this build no longer
  // draws — `usage` was one — opens on Sessions rather than on a panel nothing names.
  const [tab, setTab] = useState<ProjectTabId>(OPEN_TAB)
  const [closedDrawn, setClosedDrawn] = useState(CLOSED_PAGE)
  const [reads, setReads] = useState(0)
  const reload = () => setReads((n) => n + 1)
  const streaming = useLive(profile)
  // AFK's own row exists only where the Bot's plugin can read a project's tasks and Developer
  // Settings' AFK switch is on (`afk-mode.ts`, ADR 0254): off, the menu and the pop-up are not drawn
  // at all, so a project that could be left to work offers no way to.
  const afkFeature = usePluginFeatureOn(server, AFK_FEATURE)
  const afkOn = useAfkShown() === true
  const afk = afkFeature && afkOn
  const projectChanges = useChanges("projects", profile)
  const changing = Boolean(project && makingProject(project))

  useEffect(() => {
    if (!server) return
    readProjects(server).catch(quietly("Reading projects"))
  }, [server, reads, projectChanges])

  usePoll(() => setReads((n) => n + 1), streaming ? SAFETY_MS : HOST_WORK_MS, [], {
    active: Boolean(changing),
    immediate: false,
    onShow: false,
  })

  // This project's sessions, composed where Code composes them: the same rows, the same read
  // point and the same waiting words, so the panel and Code's list cannot disagree. A project
  // this device cannot name — its bot is gone — reads no rows at all: `null` is the hook's "no
  // key", where `undefined` would ask for every project on the device.
  const sessionRows = useSessionRows(server ? projectKey(server, projectId) : null)
  const sessions = sessionRows.sessions
  useSessionFollowUps(sessions)
  // The tab draws its rows in sections — what the reader pinned, then the section each session's
  // state names, then Closed for everything put away — so a project's own list reads as Code's does,
  // with the fifth section this tab alone holds (ADR 0202). A resolved or archived session
  // is Closed whatever its claim says: this tab is the only place those rows are drawn.
  const sections = sessionSections(
    sessionRows.rows,
    PROJECT_SECTIONS,
    (row) => row.state,
    (row) => Boolean(row.c.pinned),
    (row) => closedSession(row.c) || Boolean(row.c.archived),
  )
  // The Pull requests tab corrects what the list cannot see: a merge that lands after its session
  // closed is never read by the batch, so the closed sessions still holding a live pull request are
  // asked on their own route as the project opens, on the app's pull-request freshness — once then,
  // and again on each tick while the screen stands — so the tab is right before it is opened. Only
  // those rows are named: every other one this project holds is a row the read refuses anyway, and a
  // project with a year of sessions should not have its whole list read to find the handful.
  const heldIds = (sessions ?? []).filter(closedWithLivePrs).map((c) => c.id)
  usePoll(
    () => void refreshHeldPrs(heldIds).catch(quietly("Reading sessions' pull requests")),
    PR_MS,
    [heldIds.join()],
  )
  // Each session's title by its worktree's name, so a library file can say which filed it.
  const titles = useMemo(
    () =>
      new Map(
        (sessions ?? [])
          .filter((c) => c.worktree?.branch)
          .map((c) => [c.worktree!.branch.replace(/^hermes\//, ""), c.title]),
      ),
    [sessions],
  )
  const prs = projectPrs(sessions ?? [])
  // Done is the one section a project grows without bound, so the tab keeps the week's merges: what
  // a reader still works from. The line under the list says where the rest went.
  const now = sessionRows.now || Date.now()
  const drawn = prs.filter((pr) => prInWindow(pr, now))
  const olderMerges = prs.length - drawn.length
  const repos = project ? projectRepos(project) : []
  const subtitle = [
    profile?.name,
    repos.length > 1 ? `${repos.length} repositories` : repos[0]?.name,
  ]
    .filter(Boolean)
    .join(" · ")

  const act = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true)
    try {
      await action()
      reload()
    } catch (error) {
      tell.error(error instanceof Error ? error.message : fallback)
    } finally {
      setBusy(false)
    }
  }

  // The question prints the host's refusal itself, so this hands it on rather than saying it in a
  // toast the dialog would already have closed over.
  const remove = async () => {
    if (!profile) return
    setBusy(true)
    try {
      await deleteProject(profile, projectId)
      for (const c of sessions ?? []) {
        stopMessage(c.id)
        await deleteConversation(c.id)
      }
      setDeleting(false)
      onLeave()
    } finally {
      setBusy(false)
    }
  }

  const retry = () => {
    if (profile) void act(() => retryProject(profile, projectId), "Couldn't retry the project.")
  }

  const ready = profile && project?.status === "ready"

  const navigate = useNavigate()
  // A project that can take a session starts one from its own screen: the button hands the start
  // screen this project, this bot and the lock, so a reader already looking at the project types and
  // sends rather than picking the two again. Where the project can't take one — archived, a repository
  // still cloning, no repository at all — the button is not drawn rather than drawn and refused.
  const canStart = Boolean(ready && project && !startBlocked(project))
  const startSession = () => {
    if (!profile) return
    navigate(NEW_CHAT_PATH, {
      state: {
        project: projectKey(profile, projectId),
        bot: profile.id,
        from: `/projects/${profile.id}/${projectId}`,
        locked: true,
        // The lane this screen stands in rides on, as a session row's press carries it: a start made
        // beside the Projects list stays beside it, and so does the session it makes (ADR 0236).
        ...lane,
      },
    })
  }

  // The bar's `…`, in the one order there is: Edit and AFK above, then Select and the marks, then the
  // ending under its own rule (G7). AFK is offered only where the plugin can read a project's tasks.
  // A selection takes the whole bar in place of this menu, so nothing here has to put itself away.
  const menu = ready && (
    <BarMenu
      label="Project options"
      above={[
        { id: "usage", label: "Usage", icon: ChartColumnIcon, onSelect: () => setUsageOpen(true) },
        { id: "edit", label: "Edit", icon: PencilIcon, onSelect: () => setSettingsOpen(true) },
        ...(afk
          ? [{ id: "afk", label: "AFK", icon: MoonStarIcon, onSelect: () => setAfkOpen(true) }]
          : []),
      ]}
      marks={[
        selectItem(() => selection.start()),
        pinItem(
          Boolean(project.pinnedAt),
          () =>
            void act(
              () => updateProject(profile, projectId, { pinned: !project.pinnedAt }),
              "Couldn't pin the project.",
            ),
        ),
        archiveItem(
          project.archived,
          () =>
            void act(
              () => updateProject(profile, projectId, { archived: !project.archived }),
              "Couldn't archive the project.",
            ),
        ),
      ]}
      danger={[
        { id: "delete", label: "Delete", icon: Trash2Icon, onSelect: () => setDeleting(true) },
      ]}
    />
  )

  return (
    <div className={cn(PAGE, "relative flex min-h-0 flex-1 flex-col")}>
      {/* The whole block — the title and the line under it — is the way into Edit, the press a
          chat's bar already answers; the back control and the "…" are its siblings, so neither
          lands on it. A project still being made has no sheet to open, so it is given the name. */}
      {selection.picking ? (
        <SelectionBar ids={selection.ids} onClear={selection.clear} />
      ) : (
        <ChatHeader
          className="relative pb-2"
          title={
            ready ? (
              <ChatTitlePress title={project.name} open={settingsOpen} />
            ) : (
              (project?.name ?? "")
            )
          }
          onTitlePress={ready ? () => setSettingsOpen(true) : undefined}
          line={subtitle ? { words: subtitle } : undefined}
          head={
            beside ? undefined : (
              <HeadMark name="project">
                <FolderKanbanIcon className="size-5" />
              </HeadMark>
            )
          }
          leading={beside ? null : <BackButton label={backLabel} onClick={onLeave} />}
          actions={menu}
        />
      )}
      {project && (project.description || project.archived) && (
        <div className="flex flex-col gap-3 px-4 pb-4">
          {project.archived && (
            <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <ArchiveIcon className="size-4" /> Archived
            </p>
          )}
          {project.description && (
            <p className="text-center text-sm text-muted-foreground">{project.description}</p>
          )}
        </div>
      )}
      {/* The strip has no gutter of its own, so its hairline spans the reading column — the whole
          screen on a phone, the column's own edge where a split view leaves margins around it — and
          each panel draws the gutter its rows stand inside. Library's is the tree's own
          (`px-3 sm:px-4`), which is the one it already drew. */}
      {project && project.status !== "ready" ? (
        <ProjectClone
          project={project}
          busy={busy}
          onRetry={retry}
          onDelete={() => setDeleting(true)}
        />
      ) : (
        <Tabs value={tab} onValueChange={(id) => setTab(openedTab(id))} className="flex-1">
          <TabsList>
            {PROJECT_TABS.map((one) => (
              <TabsTrigger key={one.id} value={one.id}>
                {one.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="sessions" className="overflow-y-auto px-4">
            {/* The panel takes the Pull requests panel's own breathing room, so both start their
                content on the same line under the strip, and gives the foot's own room back when the
                New session button stands there — the last row ends above the button rather than under
                it, which a thumb would find by pressing the row it can see. */}
            <div
              className={cn(
                "py-6",
                canStart && "pb-[calc(5rem+env(safe-area-inset-bottom))]",
              )}
            >
              {sessions !== undefined &&
                (sessionRows.rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No sessions yet.</p>
                ) : (
                  // Code's own rows, drawn as Code draws them and in Code's sections: the project's
                  // name is left off the line, since every row here is this project's, and each
                  // row's link opens its own chat.
                  <div className="flex flex-col gap-4" data-slot="session-sections">
                    {sections.map((group) => {
                      const held = group.items as SessionRow[]
                      const drawn = group.key === "closed" ? held.slice(0, closedDrawn) : held
                      const more = held.length - drawn.length
                      return (
                        <ItemGroup
                          key={group.key}
                          group={group}
                          listSlot="session-rows"
                          footer={
                            more > 0 && (
                              <div className="flex justify-center pt-1">
                                <ListMore
                                  slot="show-more"
                                  onClick={() => setClosedDrawn((n) => n + CLOSED_PAGE)}
                                >
                                  Show more
                                </ListMore>
                              </div>
                            )
                          }
                        >
                          {drawn.map((row) => (
                            <li key={row.c.id}>
                              <SessionItem
                                row={row}
                                showProject={false}
                                pane={pane}
                                lane={lane}
                                now={sessionRows.now}
                                waiting={row.waiting}
                                readPoint={sessionRows.readPoint(row.c.id)}
                                selecting={selection.picking}
                                picked={selection.has(row.c.id)}
                                onPick={() => selection.toggle(row.c.id)}
                                onHold={() => selection.start(row.c.id)}
                              />
                            </li>
                          ))}
                        </ItemGroup>
                      )
                    })}
                  </div>
                ))}
            </div>
          </TabsContent>
          <TabsContent value="library" className="flex-1 overflow-y-auto">
            {server && (
              <LibraryTab
                config={server}
                projectId={projectId}
                titles={titles}
                active={tab === "library"}
              />
            )}
          </TabsContent>
          <TabsContent value="prs" className="overflow-y-auto px-4">
            <div className="py-6">
              {sessions && drawn.length === 0 && olderMerges === 0 ? (
                <p className="px-1 text-sm text-muted-foreground">No pull requests yet.</p>
              ) : (
                <div className="flex flex-col gap-6">
                  {PR_GROUPS.map((group) => {
                    const list = drawn.filter((pr) => group.states.includes(pr.state))
                    if (!list.length) return null
                    return (
                      <Group
                        key={group.label}
                        label={group.label}
                        count={list.length}
                        fold={group.fold}
                      >
                        {list.map((pr) => (
                          <PrRow key={prKey(pr)} pr={pr} density="list" />
                        ))}
                      </Group>
                    )
                  })}
                  {olderMerges > 0 && (
                    <p className="px-1 text-center text-sm text-muted-foreground/80">
                      {OLDER_MERGES_NOTE}
                    </p>
                  )}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      )}

      {canStart && tab === "sessions" && !picking && (
        <Fab
          data-start-session
          icon={PlusIcon}
          label="New session"
          description="New session"
          onPress={startSession}
        />
      )}

      {ready && (
        <ProjectSettings
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          profile={profile}
          project={project}
          onChanged={reload}
        />
      )}

      {ready && afk && server && (
        <AfkPopup open={afkOpen} onOpenChange={setAfkOpen} config={server} projectId={projectId} />
      )}

      {ready && server && (
        <ProjectUsagePopup
          open={usageOpen}
          onOpenChange={setUsageOpen}
          config={server}
          project={project}
        />
      )}

      <ConfirmDestructive
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this project?"
        description={
          ready
            ? "It leaves this device. Its sessions stay with Hermes."
            : "The server deletes the project and its cloned folders."
        }
        confirmLabel="Delete"
        busy={busy}
        onConfirm={remove}
      />
    </div>
  )
}

function ProjectClone({
  project,
  busy,
  onRetry,
  onDelete,
}: {
  project: HermesProject
  busy: boolean
  onRetry: () => void
  onDelete: () => void
}) {
  const failed = project.status === "failed"
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto p-6">
      {/* `m-auto` rather than the column's own centring: a clone's error can be longer than the
          screen, and a centred column scrolls its first lines out of reach. */}
      <div className="m-auto flex w-full max-w-prose flex-col items-center gap-4 text-center">
        <span
          className={
            failed
              ? "flex size-16 items-center justify-center rounded-full bg-warning/15 text-warning"
              : "flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary"
          }
        >
          {failed ? (
            <TriangleAlertIcon className="size-8" aria-hidden />
          ) : (
            <Spinner className="size-8" />
          )}
        </span>
        <h2 className="text-lg font-semibold tracking-tight">
          {failed ? "Couldn't create this project" : cloneLine(project)}
        </h2>
        {failed && (
          <p className="text-sm break-words whitespace-pre-wrap text-muted-foreground">
            {project.error ?? CLONE_FAILED}
          </p>
        )}
        {failed && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button size="lg" className="h-12 rounded-full px-5" disabled={busy} onClick={onRetry}>
              <RotateCcwIcon /> Retry
            </Button>
            <Button
              variant="destructive"
              size="lg"
              className="h-12 rounded-full px-5"
              disabled={busy}
              onClick={onDelete}
            >
              <Trash2Icon /> Delete
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/** A finished group longer than this starts folded. */
const FOLD_OVER = 5

/**
 * A titled list that folds away; a finished one (`fold`) longer than `FOLD_OVER` starts folded.
 * It's mounted once its first item is known, so that count decides. Its heading is the app's own
 * (`SectionHeading`), worded as this screen has always worded it, `Open (3)`.
 */
function Group({
  label,
  count,
  fold,
  children,
}: {
  label: string
  count: number
  fold?: boolean
  children: ReactNode
}) {
  return (
    <Collapsible defaultOpen={!fold || count <= FOLD_OVER} render={<section aria-label={label} />}>
      <SectionHeading
        fold
        triggerClassName="group -mx-1 flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label} ({count})
      </SectionHeading>
      <CollapsibleContent>
        <RowList>{children}</RowList>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Every session's pull requests, each once, newest number first. */
function projectPrs(sessions: Conversation[]) {
  const byKey = new Map<string, PullRequestRef>()
  for (const pr of sessions.flatMap((c) => c.prs ?? [])) {
    const key = prKey(pr)
    const known = byKey.get(key)
    if (!known || pr.at > known.at) byKey.set(key, pr)
  }
  return [...byKey.values()].sort(byNewestPr)
}
