import { useCallback, useEffect, useMemo, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { FolderKanbanIcon, PlusIcon } from "lucide-react"
import { Navigate } from "react-router"

import { HOST_WORK_MS, LIST_MS, SAFETY_MS } from "@/lib/freshness"
import { ChatHeader } from "@/components/chat/chat-header"
import { Chip, ChipRow } from "@/components/chip"
import { RowList } from "@/components/item-list"
import { CHATS_SEARCH_FIELD_ID, ListFoot } from "@/components/list-foot"
import { NewProjectPopup } from "@/components/new-project"
import { ProjectItem } from "@/components/project-row"
import { SearchField } from "@/components/search-field"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { namesOf } from "@/lib/bot-name"
import { PROJECTS_PATH } from "@/lib/list-screens"
import { connectionKey, hostTargets } from "@/lib/connection"
import { listEnabledProfiles, saveChatFilter } from "@/lib/db"
import { PAGE_BODY } from "@/lib/layout"
import { useListScroll } from "@/lib/list-scroll"
import { useAllLive, useAnyChange } from "@/lib/live"
import { useXLarge } from "@/lib/media"
import { itemToOpen, useProjectsPane, type FeaturePane } from "@/lib/pane"
import { usePoll } from "@/lib/poll"
import {
  emptyProjects,
  filterProjectRows,
  orderProjects,
  PROJECT_FILTERS,
  projectList,
  rowsOf,
} from "@/lib/project-list"
import { makingProject, syncProjects, useProjectMakers, useProjectsCopy } from "@/lib/projects"
import { quietly } from "@/lib/report"
import { createSignal, createStore } from "@/lib/store"
import { tell } from "@/lib/tell"
import { useChatFilter } from "@/lib/use-chat-filter"
import { cn } from "@/lib/utils"

/** How long a wait runs before it is drawn as Loading: a kept list lands in a frame or two. */
const LOADING_MS = 150

/** Asks the list to open the New project sheet, from the empty pane beside it. */
const newProjectAsked = createSignal()

/** The projects the list shows that can be opened, top first, as `<bot>/<project>`. */
const openable = createStore<string[] | undefined>(undefined)

/** Projects: every bot's Hermes Projects, and one project's detail beside them where there's room. */
export function ProjectsPage() {
  const pane = useProjectsPane()
  const keys = openable.use()
  if (!pane) return <ProjectsList />
  if (!keys) return null
  const open = itemToOpen("projects", keys)
  if (open) return <Navigate to={`/projects/${open}`} replace />
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary">
        <FolderKanbanIcon className="size-8" aria-hidden />
      </span>
      <h2 className="text-lg font-semibold tracking-tight">No projects yet</h2>
      <Button size="lg" className="h-12 rounded-full px-5" onClick={() => newProjectAsked.notify()}>
        <PlusIcon /> New project
      </Button>
    </div>
  )
}

/** The list kept on screen beside the open project (see `useProjectsPane`). */
export function ProjectsPane({ pane }: { pane: FeaturePane }) {
  return <ProjectsList pane={pane} />
}

function ProjectsList({ pane }: { pane?: FeaturePane }) {
  const profiles = useLiveQuery(listEnabledProfiles, [])
  const [tick, setTick] = useState(0)
  const [settled, setSettled] = useState(false)
  // The list's own beat: the bar holds no refresh of its own.
  const refresh = useCallback(() => setTick((n) => n + 1), [])
  // The list's place, so a project opened from it leaves the reader where they were (ADR 0257).
  const scroller = useListScroll("projects")

  // The connections, so a sync rewriting a profile row doesn't build the servers again and read
  // them again: only a bot's address or key changing is a change to what is asked.
  const connectionsKey = (profiles ?? []).map((profile) => connectionKey(profile)).join("\n")
  // The bots' own fields, for the same reason: a row is labelled again when a name or a face moves,
  // without asking the host anything.
  const profilesKey = (profiles ?? [])
    .map((profile) => [profile.id, profile.name, profile.botId, connectionKey(profile)].join("\n"))
    .join("\n\n")

  // One server per connection, from the first enabled bot on it — `hostTargets`, the one rule for who a
  // twin is: a twin bot reads the same list.
  const servers = useMemo(
    () =>
      hostTargets((profiles ?? []).filter((profile) => profile.apiKey)).map(
        ({ baseUrl, apiKey }) => ({
          baseUrl,
          apiKey,
        }),
      ),
    // `profiles` is read here, but `connectionsKey` is what it is read for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [connectionsKey],
  )

  const lists = useProjectsCopy(servers)
  // A list this device holds for one of this screen's own connections is an answer already; one
  // another bot left behind, under a key none of these servers has, answers nothing here.
  const answered = servers.some((server) => lists.has(connectionKey(server)))
  const streaming = useAllLive(profiles)
  const changes = useAnyChange("projects")
  const [query, setQuery] = useState("")
  const wide = useXLarge()
  const filter = useChatFilter(PROJECTS_PATH, PROJECT_FILTERS)

  usePoll(refresh, streaming ? SAFETY_MS : LIST_MS, [], { immediate: false })

  const all = useMemo(
    () => (profiles ? orderProjects(rowsOf(profiles, lists)) : []),
    // The bots' own fields, not the live query's object: `profilesKey` is what the rows read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profilesKey, lists],
  )
  // The names the search reads a project by its bot with: a project's row draws no bot name (ADR
  // 0182), so the word a project is found by only exists where the screen hands the map over — built on
  // the fields a name reads, since a sync rewriting a profile row is no change to what it is called.
  const names = useMemo(
    () => namesOf(profiles ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profilesKey],
  )
  // One flat band, narrowed by the pill first and then by the words: the pill's rows are what a search
  // finds in, so a word can never reach a project the reader put away.
  const kept = filterProjectRows(all, filter)
  // A band narrowed to nothing by a press the reader made, so Show all has something to undo.
  const filtering = query.trim() !== "" || filter !== "all"
  const shown = projectList(kept, query, names)
  // Show all is the one press that undoes both narrowings: the words and the pill, so a miss never
  // leaves the reader one press from the rows the words hid.
  const showAll = () => {
    setQuery("")
    void saveChatFilter(PROJECTS_PATH, "all").catch(quietly("Saving the filter"))
  }
  const cloning = all.some((row) => makingProject(row.project))
  usePoll(() => setTick((n) => n + 1), HOST_WORK_MS, [], {
    active: Boolean(cloning && !streaming),
    immediate: false,
    onShow: false,
  })

  // A change a row or the New project sheet hands back: the read is sent now and is not joined to
  // one on its way, since that read was sent before the change and answers with the list it left.
  const refreshNow = useCallback(() => {
    if (!servers.length) return
    void syncProjects(servers, true).then(() => {
      setSettled(true)
    })
  }, [servers])

  useEffect(() => {
    if (!servers.length) return
    let live = true
    void syncProjects(servers).then(() => {
      if (!live) return
      setSettled(true)
    })
    return () => {
      live = false
    }
  }, [servers, tick, changes])

  // A bot can make a project where its connection answered that its plugin has them — there are no
  // per-bot results left to read that from — which is what the foot's circle is offered on.
  const makers = useProjectMakers()
  const [creating, setCreating] = useState(false)

  // The detail pane opens the one opened last, else the top one — of what the band draws, so a press
  // never lands on a project the reader cannot see (an archived one is openable under Archived, and
  // only there). One still cloning has no page yet.
  const keys =
    profiles && answered
      ? kept
          .filter((row) => row.project.status !== "cloning")
          .map((row) => `${row.profile.id}/${row.project.id}`)
      : undefined
  const joined = keys?.join("\n")
  useEffect(() => {
    openable.set(joined === undefined ? undefined : joined ? joined.split("\n") : [])
  }, [joined])
  useEffect(() => newProjectAsked.subscribe(() => setCreating(true)), [])

  // "Loading" is the truth while the screen has a server to read, the read hasn't settled and none of
  // those servers has a list; once it has settled, an empty band is a fact (or, with no list, nothing
  // to say) rather than a spinner that never stops.
  const waiting = servers.length > 0 && !settled && !answered
  // The wait is drawn only once it is real: a kept list lands in a frame or two, and a line for that
  // frame is a flash nobody read. The flag never needs clearing, since `settled` never goes back.
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    if (!waiting || waited) return
    const timer = window.setTimeout(() => setWaited(true), LOADING_MS)
    return () => window.clearTimeout(timer)
  }, [waiting, waited])

  return (
    <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <ChatHeader
        pinned
        heading
        title="Projects"
        // The pills stand pinned under the bar, as Code's list draws them: All, and the one pill that
        // reaches what the reader put away — with the search above them from the laptop width up,
        // where the bar has the room for a field (ADR 0145).
        below={
          <div className="flex flex-col gap-2">
            {wide && (
              <SearchField
                id={CHATS_SEARCH_FIELD_ID}
                value={query}
                onChange={setQuery}
                label="Search projects"
              />
            )}
            <ChipRow label="Filter projects">
              {PROJECT_FILTERS.map(({ key, label }) => (
                <Chip
                  key={key}
                  active={filter === key}
                  onClick={() =>
                    void saveChatFilter(PROJECTS_PATH, key).catch(quietly("Saving the filter"))
                  }
                >
                  {label}
                </Chip>
              ))}
            </ChipRow>
          </div>
        }
      />

      <div
        className={cn(PAGE_BODY, "flex flex-col gap-4 pb-[max(2rem,env(safe-area-inset-bottom))]")}
      >
        {waiting && waited ? (
          <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
            <Spinner className="size-4" /> Loading projects…
          </p>
        ) : shown.length > 0 ? (
          <RowList data-slot="project-rows">
            {shown.map((row) => (
              <li key={row.key}>
                <ProjectItem row={row} pane={pane} onChanged={refreshNow} />
              </li>
            ))}
          </RowList>
        ) : (
          answered && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <p className="text-sm text-muted-foreground">
                {query.trim() ? "No projects match." : emptyProjects(filter)}
              </p>
              {filtering && (
                <Button variant="outline" className="h-11 rounded-full" onClick={showAll}>
                  Show all
                </Button>
              )}
            </div>
          )
        )}
      </div>

      <ListFoot
        searchable={!wide}
        query={query}
        onQueryChange={setQuery}
        searchLabel="Search projects"
        onNew={makers.bots.length > 0 ? () => setCreating(true) : undefined}
        newLabel="New project"
      />

      <NewProjectPopup
        open={creating}
        onOpenChange={setCreating}
        profiles={makers.bots}
        onCreated={(profile, name) => {
          tell.success(`Creating ${name} on ${profile.name}`)
          refreshNow()
        }}
      />
    </div>
  )
}
