import { useEffect, useMemo, useState } from "react"
import { CodeXmlIcon, PlusIcon } from "lucide-react"
import { Navigate, useNavigate } from "react-router"

import { BarMenu, selectItem } from "@/components/chat/bar-menu"
import { ChatHeader } from "@/components/chat/chat-header"
import { Chip, ChipRow } from "@/components/chip"
import { ItemGroup, RowList } from "@/components/item-list"
import { CHATS_SEARCH_FIELD_ID, ListFoot } from "@/components/list-foot"
import { ListMore } from "@/components/list-more"
import { SearchField } from "@/components/search-field"
import { SelectionBar } from "@/components/selection-bar"
import { SessionItem } from "@/components/session-row"
import { Button } from "@/components/ui/button"
import { CODE_PATH, NEW_CHAT_PATH } from "@/lib/list-screens"
import {
  useCloseReports,
  useProjectSessions,
  useSessionFollowUps,
  useSessionRows,
  type SessionRow,
} from "@/lib/code"
import { closedAs, emptyLine, keeps, type CodeFilter, type CodePill } from "@/lib/code-filter"
import { connectionKey } from "@/lib/connection"
import { saveChatFilter } from "@/lib/db"
import { filterByFuzzy } from "@/lib/fuzzy"
import { CODE_SECTIONS, sessionSections } from "@/lib/item-groups"
import { PAGE_BODY } from "@/lib/layout"
import { useListScroll } from "@/lib/list-scroll"
import { useXLarge } from "@/lib/media"
import { itemToOpen, useCodePane, type FeaturePane } from "@/lib/pane"
import { quietly } from "@/lib/report"
import { closedSession } from "@/lib/session-work"
import { loadOlderChats, useSyncState } from "@/lib/sync"
import { tell } from "@/lib/tell"
import { useChatFilter } from "@/lib/use-chat-filter"
import { useAfkShown } from "@/lib/use-afk-shown"
import { setBackGuard } from "@/lib/native"
import { useSelection } from "@/lib/use-selection"
import { cn } from "@/lib/utils"

/**
 * Code: every coding session across projects and bots. Beside the list (see `useCodePane`) this
 * screen is the session pane: the session opened last, else the newest, else a way to start one.
 */
export function CodePage() {
  const pane = useCodePane()
  if (!pane) return <CodeList />
  return <OpenLastSession />
}

/**
 * Opens the session the pane should show, from the conversation rows alone: the list beside it reads
 * the transcripts for the rows it draws, so this read asks for none of them.
 */
function OpenLastSession() {
  const listed = useProjectSessions(undefined, { tails: false })
  const navigate = useNavigate()
  if (!listed) return null
  // Open sessions newest first, then closed ones, so a resolved session opens only when it's all
  // there is.
  const open = itemToOpen(
    "code",
    [...listed.sessions]
      .sort(
        (a, b) => Number(closedSession(a)) - Number(closedSession(b)) || b.updatedAt - a.updatedAt,
      )
      .map((c) => c.id),
  )
  if (open) return <Navigate to={`/c/${open}`} replace state={{ code: true }} />
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary">
        <CodeXmlIcon className="size-8" aria-hidden />
      </span>
      <h2 className="text-lg font-semibold tracking-tight">No sessions yet</h2>
      <Button
        size="lg"
        className="h-12 rounded-full px-5"
        onClick={() => navigate(NEW_CHAT_PATH, { state: { from: CODE_PATH } })}
      >
        <PlusIcon /> New session
      </Button>
    </div>
  )
}

/** The list kept on screen beside the open session (see `useCodePane`). */
export function CodePane({ pane }: { pane: FeaturePane }) {
  return <CodeList pane={pane} />
}

/** The pills before the projects', in the order the bar draws them. */
const FILTERS: readonly { key: CodePill; label: string }[] = [
  { key: "all", label: "All" },
  { key: "afk", label: "AFK" },
  { key: "resolved", label: "Resolved" },
]

/**
 * The pills this device draws: AFK's is left out while Developer Settings' AFK switch is off
 * (`afk-mode.ts`, ADR 0254), and `useChatFilter` reads a kept AFK pill back as All, since the list
 * no longer offers it.
 */
function filtersFor(afk: boolean): readonly { key: CodePill; label: string }[] {
  return afk ? FILTERS : FILTERS.filter((pill) => pill.key !== "afk")
}

function CodeList({ pane }: { pane?: FeaturePane }) {
  const navigate = useNavigate()
  // The list's place, so a session opened from it leaves the reader where they were (ADR 0257).
  const scroller = useListScroll("code")
  const { rows, sessions, profiles, projects, readPoint, now } = useSessionRows()
  const [query, setQuery] = useState("")
  // From the laptop width up the bar holds the search and the foot draws none, as the Chat list does.
  const wide = useXLarge()
  // AFK's own pill goes with AFK's switch, off by default: nothing this device draws offers a filter
  // for work it cannot start.
  const afk = useAfkShown() === true
  const filters = filtersFor(afk)
  // The pill this device keeps for this list, read against the pills it draws, and the project
  // chip pressed beside it: a chip narrows the band for this visit alone and writes nothing, so the
  // next open is on the kept pill (G6).
  const pill = useChatFilter(CODE_PATH, filters)
  const [chip, setChip] = useState<string>()
  const filter: CodeFilter = chip === undefined ? pill : { project: chip }

  useSessionFollowUps(sessions, pane?.selected)
  const synced = useSyncState()
  // The list's selection: a held finger or the bar's Select enters it, and the sessions it holds are
  // the picks. Code is a top-level screen, so the app's back press leaves the selection before it
  // leaves the app — the same guard Home gives its own.
  const selection = useSelection()
  const { picking, clear } = selection
  useEffect(() => {
    if (!picking) return
    return setBackGuard(() => (clear(), true))
  }, [picking, clear])
  const holding = [...(profiles?.values() ?? [])].filter(
    (profile) => (synced.heldChats[profile.id] ?? 0) > 0,
  )
  // Two bots over one profile share its token and its whole chat list (ADR 0160), so they hold the
  // same records: counted once per connection, or they would offer twice the sessions it holds.
  const held = [
    ...new Map(
      holding.map((profile) => [connectionKey(profile), synced.heldChats[profile.id]]),
    ).values(),
  ].reduce((count, one) => count + (one ?? 0), 0)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const loadOlder = async () => {
    setLoadingOlder(true)
    try {
      // A host that is away answers nothing and leaves its rows where they were, so the press has to
      // say so: the control staying put is not the reader learning that nothing was reached.
      if (!(await loadOlderChats(holding.map((profile) => profile.id))))
        tell.error("Couldn't reach the host for the older sessions.")
    } catch (error) {
      quietly("Loading older sessions")(error)
    } finally {
      setLoadingOlder(false)
    }
  }
  // A close asked for on any device is told here when it ends, whether or not this screen asked.
  useCloseReports()

  // A chip for each project that has a session, or could start one.
  const chips = [...projects.entries()]
    .filter(
      ([key, { project }]) =>
        !project.archived || rows.some((r) => r.key === key && !closedAs(r.c)),
    )
    .sort((a, b) => a[1].project.name.localeCompare(b[1].project.name))

  const showChips = rows.length > 0
  const inProject = typeof filter === "object"
  // The project a chip narrows the list to, carried to the start screen by New session: the reader
  // was already looking at it, and the screen should open on it.
  const chipped = typeof filter === "object" ? filter.project : undefined
  const filtering = Boolean(query.trim() || filter !== "all")
  // The rows a pill keeps, in the list's one order: pinned first, then last activity, newest first
  // (`useSessionRows`).
  const shown = useMemo(
    () =>
      filterByFuzzy(
        rows.filter((r) => keeps(filter, r)),
        query,
        (r) => [r.c.title, r.project?.name, r.c.worktree?.branch],
      ),
    [rows, filter, query],
  )
  // A pill of open sessions draws its rows in sections, in the order a session asks to be seen in
  // (ADR 0202): what the reader pinned, then what needs them, then what runs, then what rests. A
  // typed search is a narrowing rather than a pill, and the Resolved pill is one list of finished
  // work rather than a claim to sort — both run flat, as filtering is the list with its headers
  // removed.
  const sections = useMemo(
    () =>
      query.trim() || filter === "resolved"
        ? undefined
        : sessionSections(
            shown,
            CODE_SECTIONS,
            (row) => row.state,
            (row) => Boolean(row.c.pinned),
          ),
    [shown, filter, query],
  )

  const draw = (row: SessionRow) => (
    <li key={row.c.id}>
      <SessionItem
        row={row}
        botId={profiles?.get(row.c.profileId)?.botId}
        showProject={!inProject}
        pane={pane}
        now={now}
        waiting={row.waiting}
        readPoint={readPoint(row.c.id)}
        selecting={selection.picking}
        picked={selection.has(row.c.id)}
        onPick={() => selection.toggle(row.c.id)}
        onHold={() => selection.start(row.c.id)}
      />
    </li>
  )

  return (
    <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {selection.picking ? (
        <SelectionBar ids={selection.ids} onClear={selection.clear} />
      ) : (
        <ChatHeader
          pinned
          heading
          title="Code"
          actions={<BarMenu label="Code options" marks={[selectItem(() => selection.start())]} />}
          // The project chips are pinned with the bar in the pill slot, and the search stands with them
          // from the laptop width up, as a bot's chat list has it (ADR 0145).
          below={
            wide || showChips ? (
              <div className="flex flex-col gap-2">
                {wide && (
                  <SearchField
                    id={CHATS_SEARCH_FIELD_ID}
                    value={query}
                    onChange={setQuery}
                    label="Search sessions"
                  />
                )}
                {showChips && (
                  <ChipRow label="Filter sessions">
                    {filters.map(({ key: one, label }) => (
                      <Chip
                        key={one}
                        active={filter === one}
                        onClick={() => {
                          setChip(undefined)
                          void saveChatFilter(CODE_PATH, one).catch(quietly("Saving the filter"))
                        }}
                      >
                        {label}
                      </Chip>
                    ))}
                    {chips.map(([key, { project }]) => {
                      const active = inProject && filter.project === key
                      return (
                        <Chip
                          key={key}
                          active={active}
                          onClick={() => setChip(active ? undefined : key)}
                        >
                          {project.name}
                        </Chip>
                      )
                    })}
                  </ChipRow>
                )}
              </div>
            ) : undefined
          }
        />
      )}

      <div
        className={cn(
          PAGE_BODY,
          "flex flex-col gap-4 pt-2 pb-[max(2rem,env(safe-area-inset-bottom))]",
        )}
      >
        {sessions && rows.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {held > 0 ? "No sessions in the last month." : "No sessions yet."}
          </p>
        )}
        {rows.length > 0 && shown.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {query.trim() ? "No sessions match." : emptyLine(filter)}
            </p>
            {filtering && (
              <Button
                variant="outline"
                className="h-11 rounded-full"
                onClick={() => {
                  setQuery("")
                  setChip(undefined)
                }}
              >
                Show all
              </Button>
            )}
          </div>
        )}

        {shown.length > 0 &&
          (sections ? (
            <div className="flex flex-col gap-4" data-slot="session-sections">
              {sections.map((group) => (
                <ItemGroup key={group.key} group={group} sticky listSlot="session-rows">
                  {(group.items as SessionRow[]).map(draw)}
                </ItemGroup>
              ))}
            </div>
          ) : (
            <RowList data-slot="session-rows">{shown.map(draw)}</RowList>
          ))}

        {/*
          The pill this screen ends a list with (`Show all`), in the ghost variant so it is words over
          the page rather than a shape standing on it. It stands even when the month holds nothing, or a
          device that arrived to an old account would open on an empty screen with no way to its
          sessions.
        */}
        {held > 0 && (
          <ListMore slot="load-older" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? "Loading older sessions…" : "Load older sessions"}
          </ListMore>
        )}
      </div>

      <ListFoot
        searchable={!wide}
        query={query}
        onQueryChange={setQuery}
        // A chip's project rides along, so the start screen opens on the one the reader filtered to.
        onNew={() =>
          navigate(NEW_CHAT_PATH, {
            state: { from: CODE_PATH, ...(chipped ? { project: chipped } : {}) },
          })
        }
        newLabel="New session"
        searchLabel="Search sessions"
      />
    </div>
  )
}
