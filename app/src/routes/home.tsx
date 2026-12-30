/**
 * Home: the app's tree of rooms, agents and their work (ADR 0236).
 *
 * A **Rooms** section stands above an **Agents** one, each drawn only when it holds something. An
 * agent's row opens its Main; the arrow at its end unfolds it into its projects, alphabetical, and
 * then its chats by recent activity. A project's row opens the project; its own arrow unfolds the
 * open sessions it holds. Search narrows the whole tree and opens the branches it matched in, without
 * writing over the set the reader arranged.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { MessageCircleIcon } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { Navigate, useLocation, useNavigate } from "react-router"

import { BotChatRow } from "@/components/chat/bot-chat-row"
import { BarMenu, selectItem } from "@/components/chat/bar-menu"
import { ChatHeader } from "@/components/chat/chat-header"
import { AgentRow } from "@/components/home/rows"
import { ItemGroup } from "@/components/item-list"
import { NewProjectPopup } from "@/components/new-project"
import { SelectionBar } from "@/components/selection-bar"
import { EmptyPane } from "@/components/empty-pane"
import { useCreateBot } from "@/components/create-bot"
import { CHATS_SEARCH_FIELD_ID, ListFoot } from "@/components/list-foot"
import { SearchField } from "@/components/search-field"
import { botMainPath } from "@/lib/bot-tabs"
import { useBotMain, useBotRows } from "@/lib/chat-rows"
import { useSessionRows } from "@/lib/code"
import { connectionKey, hostTargets } from "@/lib/connection"
import { db, getOpeningBot, listEnabledProfiles } from "@/lib/db"
import { homeHosts, homeTree, narrowHome, type HomeAgent } from "@/lib/home-tree"
import {
  isOpen,
  openBranch,
  readHomeOpen,
  toggleOpen,
  writeHomeOpen,
  type HomeOpen,
} from "@/lib/home-open"
import { readLastOpen } from "@/lib/last-open"
import { useAllLiveRuns } from "@/lib/waiting"
import { PAGE_BODY } from "@/lib/layout"
import { useListScroll } from "@/lib/list-scroll"
import { useXLarge } from "@/lib/media"
import { setBackGuard } from "@/lib/native"
import { useNav } from "@/lib/nav"
import { rowsOf } from "@/lib/project-list"
import { syncProjects, useProjectMakers, useProjectsCopy } from "@/lib/projects"
import { useCanMakeRoom } from "@/lib/room"
import { tell } from "@/lib/tell"
import { useBotSort, useNow } from "@/lib/threads"
import { useReadPoint } from "@/lib/read-point"
import { useSelection } from "@/lib/use-selection"
import { cn } from "@/lib/utils"
import type { FeaturePane } from "@/lib/pane"
import { useHomePane } from "@/lib/pane"
import { HOME_STATE } from "@/lib/lane"

/** Home's own screen: the tree. At the split width it is the item lane beside `HomePane`. */
export function HomePage() {
  // The tree stands in the lane beside this screen, so the item lane asks for one rather than
  // drawing the list a second time — and at a width that holds two panes it opens the conversation
  // the reader left rather than an empty pane (ADR 0240).
  return useHomePane() ? <HomeOpening /> : <HomeList />
}

/** What Home's item lane opens with nothing beside it yet: the conversation, or the bot whose Main. */
type HomeItem = { chat: string } | { bot: string } | { none: true }

/**
 * Home's item lane at the split width, with no row pressed: the conversation this device drew last,
 * while it drew it within the hour — else the **Main** of the bot this device was last on, else the
 * first bot the picker lists — so a wide screen lands in a conversation rather than in an empty pane.
 * A bot this device holds no Main for opens its doorway, as its agent's row does. Nothing stands in
 * the lane where this device holds no bot at all, which onboarding does not leave reachable.
 */
function HomeOpening() {
  const opening = useLiveQuery<HomeItem | undefined>(async () => {
    const last = readLastOpen()
    if (last) {
      const chat = await db.conversations.get(last)
      const bot = chat ? await db.profiles.get(chat.profileId) : undefined
      // A canvas's chat and a run's record have screens of their own, and a bot this device turned
      // off is no row of Home, so none of them is where Home opens.
      if (chat && bot && !bot.disabled && !chat.canvasId && !chat.routine) return { chat: last }
    }
    const bot = await getOpeningBot()
    return bot ? { bot: bot.id } : { none: true }
  }, [])
  const botId = opening && "bot" in opening ? opening.bot : ""
  if (!opening) return null
  if ("chat" in opening) return <Navigate to={`/c/${opening.chat}`} state={HOME_STATE} replace />
  if ("none" in opening) {
    return (
      <EmptyPane icon={MessageCircleIcon} slot="home-pane-empty">
        Pick a chat
      </EmptyPane>
    )
  }
  // Keyed by the bot, so a Main read for one bot is never drawn for another while its own is out.
  return <BotOpening key={botId} bot={opening.bot} />
}

/**
 * The bot Home opens: its **Main** where this device holds one, else its doorway — the same target the
 * bot's agent row presses. Nothing is drawn while the Main is read, so a lane never flashes the
 * doorway it is about to leave.
 */
function BotOpening({ bot }: { bot: string }) {
  const main = useBotMain(bot)
  if (main === undefined) return null
  return <Navigate to={main ? `/c/${main}` : botMainPath(bot)} state={HOME_STATE} replace />
}

/** The list kept on screen beside the screen Home opened (ADR 0236). */
export function HomePane({ pane: _pane }: { pane: FeaturePane }) {
  return <HomeList />
}

function HomeList() {
  const navigate = useNavigate()
  // The tree's place, so a project or a chat opened from it leaves the reader where they were.
  const scroller = useListScroll("home")
  const { back } = useNav()
  const bots = useLiveQuery(async () => listEnabledProfiles(), [])
  // A bot's own Main is no chat row — the agent's row opens it — but the id is what that press
  // needs, and the rows read answers for every bot's at once.
  const answer = useBotRows(
    (bots ?? []).map((bot) => bot.id),
    "all",
  )
  // Code's read: every project session this device holds, and the projects it names them with.
  const sessions = useSessionRows()
  // The host's answer for every chat's run, read once for the tree: a run started on another device
  // is in flight here too, and the row says so.
  const runs = useAllLiveRuns()
  const readPoint = useReadPoint()
  const [sort] = useBotSort()
  // The lane's open item: Home marks the row it holds, and a second press takes its place rather
  // than stacking another step behind it.
  const pane = useHomePane()
  const selectedId = pane?.selected
  // Home's own address is the list, not the item beside it: the first press steps off the tree, and
  // a second — with a row already beside it — takes that row's place, as every list's rows do.
  const { pathname } = useLocation()
  const replace = Boolean(pane?.open) && pathname !== "/"
  const now = useNow()
  const wide = useXLarge()
  const canMakeRoom = useCanMakeRoom()
  // The bots whose Host can make a project, and whether they have answered: the sheet's own list.
  const makers = useProjectMakers()
  const { item: createBotItem, sheet: createBotSheet } = useCreateBot()
  const [startingProject, setStartingProject] = useState(false)
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState<HomeOpen>(readHomeOpen)
  // The tree's selection: a held finger or the bar's Select enters it, and it holds the ids of the
  // chats, sessions and rooms the reader picked.
  const selection = useSelection()
  // The connections' project lists, kept on this device and filled by Code's own read: Home draws
  // every project a bot has, so the folder a bot would start work in is there before a session is.
  const connectionsKey = (bots ?? []).map((bot) => connectionKey(bot)).join("\n")
  const servers = useMemo(
    () =>
      hostTargets((bots ?? []).filter((bot) => bot.apiKey)).map(({ baseUrl, apiKey }) => ({
        baseUrl,
        apiKey,
      })),
    // `bots` is read here, but `connectionsKey` is what it is read for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [connectionsKey],
  )
  const lists = useProjectsCopy(servers)
  const projects = useMemo(() => (bots ? rowsOf(bots, lists) : []), [bots, lists])
  // Under host headings every agent reads by its own name (ADR 0258): the heading is the one place
  // this screen says which host a bot answers at.
  const tree = useMemo(
    () =>
      homeTree({
        bots: bots ?? [],
        rows: answer?.rows ?? [],
        projects,
        sessions: sessions?.rows ?? [],
        readPoint,
        sort,
        runs,
      }),
    [bots, answer, projects, sessions, readPoint, sort, runs],
  )
  const searching = query.trim() !== ""
  const { tree: shown, reveal } = useMemo(() => narrowHome(tree, query), [tree, query])
  const hosts = useMemo(() => homeHosts(bots ?? [], shown.agents), [bots, shown])
  const mains = useMemo(
    () => new Map((answer?.mains ?? []).map((main) => [main.profileId, main.id])),
    [answer?.mains],
  )
  // Home is the app's first entry, so its back press is the app's own: a press with something behind
  // it steps back, and the one with nothing leaves. With a selection standing the same press puts the
  // selection away instead — the mode is the reader's own doing, and it is closed by the way they
  // leave anything else (ADR 0154's latch read the other way round).
  const { picking, clear } = selection
  const step = useMemo(() => back(), [back])
  const leave = useMemo(() => (picking ? () => (clear(), true) : step), [picking, clear, step])
  useEffect(() => setBackGuard(leave), [leave])
  const setBranch = (bucket: "agents" | "projects", id: string) =>
    setOpen((held) => {
      const next = toggleOpen(held, bucket, id)
      writeHomeOpen(next)
      return next
    })
  // A project's press unfolds it where the tree stands beside the project it opens, since the press
  // made room for the folder; at one pane it leaves the tree, so the arrow stays the way in. A search
  // is a look rather than an edit, so its reveal writes nothing (ADR 0236, ADR 0239).
  const unfold = (key: string) =>
    setOpen((held) => {
      if (searching) return held
      const next = openBranch(held, "projects", key)
      if (next !== held) writeHomeOpen(next)
      return next
    })
  const agentOpen = (id: string) =>
    searching ? reveal.agents.includes(id) : isOpen(open, "agents", id)
  const projectOpen = (key: string) =>
    searching ? reveal.projects.includes(key) : isOpen(open, "projects", key)
  const agentRow = (agent: HomeAgent) => (
    <AgentRow
      key={agent.bot.id}
      agent={agent}
      mainId={mains.get(agent.bot.id)}
      open={agentOpen(agent.bot.id)}
      onToggle={() => setBranch("agents", agent.bot.id)}
      clocks={{ now, readPoint }}
      projectOpen={projectOpen}
      onProject={(key) => setBranch("projects", key)}
      onUnfold={pane?.open ? unfold : undefined}
      selected={Boolean(mains.get(agent.bot.id) && mains.get(agent.bot.id) === selectedId)}
      selectedId={selectedId}
      replace={replace}
      runs={runs}
      selection={selection}
    />
  )
  // Nothing is drawn until every read has answered: an empty set would say "No agents yet." over a
  // device that holds them.
  if (!bots || !answer) return null
  return (
    <>
      <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {selection.picking ? (
          <SelectionBar ids={selection.ids} onClear={selection.clear} />
        ) : (
          <ChatHeader
            pinned
            heading
            title="Home"
            actions={
              <BarMenu
                label="Home options"
                above={createBotItem ? [createBotItem] : undefined}
                marks={[selectItem(() => selection.start())]}
              />
            }
            below={
              wide ? (
                <SearchField
                  id={CHATS_SEARCH_FIELD_ID}
                  value={query}
                  onChange={setQuery}
                  label="Search home"
                />
              ) : undefined
            }
          />
        )}
        <div
          className={cn(
            PAGE_BODY,
            "flex flex-col gap-5 pt-2 pb-[max(2rem,env(safe-area-inset-bottom))]",
          )}
        >
          {shown.rooms.length > 0 && (
            <ItemGroup group={{ label: "Rooms", items: shown.rooms }} listSlot="home-rooms">
              {shown.rooms.map((row) => (
                <li key={row.id}>
                  <BotChatRow
                    row={row}
                    now={now}
                    readPoint={readPoint(row.id)}
                    selected={row.id === selectedId}
                    pickSize="glyph"
                    selecting={selection.picking}
                    picked={selection.has(row.id)}
                    onPick={() => selection.toggle(row.id)}
                    onHold={() => selection.start(row.id)}
                    link={{ to: `/c/${row.id}`, state: HOME_STATE, replace }}
                  />
                </li>
              ))}
            </ItemGroup>
          )}
          <div data-slot="home-hosts" className="contents">
            {hosts.map((host) => (
              <ItemGroup
                key={host.key || host.label}
                group={{ label: host.label, items: host.agents }}
                listSlot="home-agents"
              >
                {host.agents.map(agentRow)}
              </ItemGroup>
            ))}
          </div>
          {searching && shown.rooms.length === 0 && shown.agents.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">Nothing matches.</p>
          )}
          {!searching && shown.agents.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">No agents yet.</p>
          )}
        </div>
        <ListFoot
          canMakeRoom={canMakeRoom}
          searchable={!wide}
          query={query}
          onQueryChange={setQuery}
          onNewChat={() => navigate("/new", { state: HOME_STATE })}
          onNewRoom={() => navigate("/new-room", { state: HOME_STATE })}
          onNewProject={() => setStartingProject(true)}
          searchLabel="Search home"
        />
      </div>
      {createBotSheet}
      <NewProjectPopup
        open={startingProject}
        onOpenChange={setStartingProject}
        profiles={makers.bots}
        checking={!makers.answered}
        onCreated={(profile, name, project) => {
          tell.success(`Creating ${name} on ${profile.name}`)
          void syncProjects(servers, true)
          // The reader's next act is to work in it, so the tree hands them the project — with Home's
          // lane, since the press that made it was the tree's (ADR 0236).
          if (project) {
            navigate(`/projects/${profile.id}/${project.id}`, { state: { project, home: true } })
          }
        }}
      />
    </>
  )
}
