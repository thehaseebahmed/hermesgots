/**
 * Home's rows: an agent, a project folder, a chat and a session, all drawn as the tree's own
 * controls rather than as a list's rows.
 *
 * An agent and a folder each answer two presses, so each is a row with a link and a trailing fold
 * button — the shape no single `ItemRow` can be, since a button may not stand inside one. A chat and
 * a session have one press, so they are `ItemRow`s: the mark `homeMark` names in the lead, the title
 * beside it, and the last activity at the end.
 */
import type { ReactNode } from "react"
import {
  ChevronDownIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  FolderKanbanIcon,
  GitPullRequestArrowIcon,
  PinIcon,
} from "lucide-react"
import { Link } from "react-router"

import { Bot } from "@/components/bot"
import { ItemRow, RowList } from "@/components/item-list"
import { Spinner } from "@/components/ui/spinner"
import { UnreadNews } from "@/components/unread-dot"
import { botMainPath } from "@/lib/bot-tabs"
import { type BotListRow } from "@/lib/chat-list"
import {
  homeAge,
  homeMark,
  sessionNeeds,
  sessionUnread,
  threadUnread,
  type HomeAgent,
  type HomeFolder,
  type HomeMark,
} from "@/lib/home-tree"
import { HOME_STATE } from "@/lib/lane"
import type { LiveRunStatus } from "@/lib/hermes"
import { lastActivityAt, runInFlight, type ReadPoint } from "@/lib/session-work"
import type { Selection } from "@/lib/use-selection"
import { cn } from "@/lib/utils"

const ROW =
  // The row keeps 2px of its height outside its press rather than inside it: `py-1.75` around a 44px
  // fold, and the list it stands in gives back the 2px as a gap, so a row stands as far from the next
  // as it did while two hover shades never meet.
  "-mx-2 flex min-h-13.5 w-[calc(100%+1rem)] items-center gap-1.5 rounded-2xl px-2 py-1.75 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"

/**
 * An agent's or a folder's row. The row is the wrapper rather than the link, so an open agent's shade
 * covers its unread count and its fold too, which a link that took the whole width could not reach.
 */
function TreeRow({ shaded, children }: { shaded?: boolean; children: ReactNode }) {
  return (
    <div data-list-row className={cn(ROW, "gap-1", shaded && "bg-muted hover:bg-muted")}>
      {children}
    </div>
  )
}

/** Home's leading slot, drawn bare: no disc behind the mark, so the tree is a list of things itself. */
function Lead({ children }: { children: ReactNode }) {
  return (
    <span data-slot="home-lead" className="flex h-10 w-10 shrink-0 items-center justify-center">
      {children}
    </span>
  )
}

/** A bare mark's ink, the same for every row's glyph. */
const ICON = "size-5 text-muted-foreground"

/**
 * Every mark in the lead is the loader's own measure, so a row's column reads as one width however
 * the row stands: 16px, the size component-ux gives `Spinner` (`MARK` never rides a class of its own).
 */
const MARK = "size-4 shrink-0"

/**
 * One row's mark, as `homeMark` names it: the loader while a run works, the alert while it waits on
 * the reader, the dot for news, the pull request's arrow where one is green, the pin where the
 * reader pinned it, and a plain dotted circle at rest — a place kept for a mark rather than a glyph
 * saying something. The pin and the arrow are spoken in their state's words; the dotted circle says
 * nothing, since it is the absence of one.
 */
function Mark({ mark }: { mark: HomeMark }) {
  switch (mark) {
    case "working":
      return <Spinner className={MARK} />
    case "waiting":
      return <CircleAlertIcon data-slot="home-waiting" className={cn(MARK, "text-warning")} />
    case "unread":
      return <UnreadNews />
    case "ready":
      return (
        <GitPullRequestArrowIcon
          data-slot="home-ready"
          className={cn(MARK, "text-success")}
          aria-label="Ready"
          role="img"
        />
      )
    case "pinned":
      return (
        <PinIcon
          data-slot="home-pinned"
          className={cn(MARK, "text-muted-foreground")}
          aria-label="Pinned"
          role="img"
        />
      )
    default:
      return (
        <CircleDashedIcon
          data-slot="home-idle"
          className={cn(MARK, "text-muted-foreground/60")}
          aria-hidden
        />
      )
  }
}

/** One count with its word, singular where there is one. */
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** The unread count a fold wears before its chevron: how much under it this device has not read. */
function UnreadCount({ n }: { n: number }) {
  if (!n) return null
  return (
    <span
      data-slot="home-unread-count"
      className="shrink-0 text-xs font-medium text-info tabular-nums"
    >
      {n}
      <span className="sr-only"> unread</span>
    </span>
  )
}

const FOLD =
  "flex size-11 shrink-0 items-center justify-center rounded-2xl text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"

/** What a row reads of this device's clocks: how old it is, and how far it has been read. */
export interface RowClocks {
  now: number
  readPoint: ReadPoint
}

/** The row of one agent: a press onto its Main, and an arrow that unfolds its work. */
export function AgentRow({
  agent,
  mainId,
  open,
  onToggle,
  clocks,
  projectOpen,
  onProject,
  onUnfold,
  selected,
  selectedId,
  replace,
  runs,
  selection,
}: {
  agent: HomeAgent
  /** The bot's Main, where this device holds one; its own door where it doesn't. */
  mainId?: string
  open: boolean
  onToggle: () => void
  clocks: RowClocks
  /** Whether a project of this agent's is unfolded, by its key. */
  projectOpen: (key: string) => boolean
  onProject: (key: string) => void
  /** Opens the folder a project's press navigated from, where the tree stands beside it (ADR 0239). */
  onUnfold?: (key: string) => void
  /** Whether this agent's Main is the row the lane holds open. */
  selected?: boolean
  /** The row the lane holds open among this agent's work, by its id: a chat, a session or a project. */
  selectedId?: string
  /** Whether the press takes the place of the item already beside Home, rather than stepping onto it. */
  replace?: boolean
  /** What the host says of each run, by the session a chat answers at. */
  runs?: Record<string, LiveRunStatus>
  /** The tree's selection, where the screen offers one: its chats and sessions become picks. */
  selection?: Selection
}) {
  const panel = `home-agent-${agent.bot.id}`
  return (
    <li>
      <TreeRow shaded={open || selected}>
        <Link
          to={mainId ? `/c/${mainId}` : botMainPath(agent.bot.id)}
          state={HOME_STATE}
          replace={replace}
          aria-current={selected ? "page" : undefined}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lead>
            <Bot id={agent.bot.botId} label={agent.label} className="size-9" />
          </Lead>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{agent.label}</span>
            <span
              data-slot="home-agent-counts"
              className="block truncate text-xs text-muted-foreground"
            >
              {count(agent.projects.length, "Project")}, {count(agent.threads.length, "Thread")}
            </span>
          </span>
        </Link>
        <UnreadCount n={agent.unread} />
        <button
          type="button"
          className={FOLD}
          aria-expanded={open}
          aria-controls={panel}
          aria-label={`${open ? "Collapse" : "Expand"} ${agent.label}`}
          onClick={onToggle}
        >
          <ChevronDownIcon
            className={cn("size-5 transition-transform", open && "rotate-180")}
            aria-hidden
          />
        </button>
      </TreeRow>
      {open && (
        <div id={panel} data-slot="home-agent-body" className="flex flex-col gap-0.5 pt-0.5 pb-1.5">
          <AgentBody
            agent={agent}
            clocks={clocks}
            projectOpen={projectOpen}
            onProject={onProject}
            onUnfold={onUnfold}
            selectedId={selectedId}
            replace={replace}
            runs={runs}
            selection={selection}
          />
        </div>
      )}
    </li>
  )
}

/** What an open agent holds: its projects first, alphabetical, then its chats by recent activity. */
function AgentBody({
  agent,
  clocks,
  projectOpen,
  onProject,
  onUnfold,
  selectedId,
  replace,
  runs,
  selection,
}: {
  agent: HomeAgent
  clocks: RowClocks
  projectOpen: (key: string) => boolean
  onProject: (key: string) => void
  onUnfold?: (key: string) => void
  selectedId?: string
  replace?: boolean
  runs?: Record<string, LiveRunStatus>
  selection?: Selection
}) {
  if (!agent.projects.length && !agent.threads.length)
    return <p className="px-1 py-2 text-sm text-muted-foreground">Nothing here yet.</p>
  return (
    <>
      {agent.projects.length > 0 && (
        <RowList data-slot="home-folders">
          {agent.projects.map((folder) => (
            <FolderRow
              key={folder.key}
              agent={agent}
              folder={folder}
              open={projectOpen(folder.key)}
              onToggle={() => onProject(folder.key)}
              onUnfold={onUnfold ? () => onUnfold(folder.key) : undefined}
              clocks={clocks}
              selected={selectedId === `${agent.bot.id}/${folder.project.id}`}
              selectedId={selectedId}
              replace={replace}
              selection={selection}
            />
          ))}
        </RowList>
      )}
      {agent.threads.length > 0 && (
        <RowList data-slot="home-threads">
          {agent.threads.map((row) => (
            <li key={row.id}>
              <ChatRow
                row={row}
                clocks={clocks}
                live={row.session ? runs?.[row.session] : undefined}
                selected={selectedId === row.id}
                replace={replace}
                selection={selection}
              />
            </li>
          ))}
        </RowList>
      )}
    </>
  )
}

/**
 * One project: the row opens the project's page, and the arrow at its end unfolds the open sessions
 * it holds. A project with none still stands — the folder is the project, not a filter over work.
 * Where the tree stands beside what it opened, the press unfolds the folder it names too, since it
 * made room for it; where one pane stands alone the press leaves the tree, so the arrow is the way in
 * (ADR 0239).
 */
function FolderRow({
  agent,
  folder,
  open,
  onToggle,
  onUnfold,
  clocks,
  selected,
  selectedId,
  replace,
  selection,
}: {
  agent: HomeAgent
  folder: HomeFolder
  open: boolean
  onToggle: () => void
  /** Unfolds the folder on the press too, where the tree stands beside the project it opens. */
  onUnfold?: () => void
  clocks: RowClocks
  selected?: boolean
  selectedId?: string
  replace?: boolean
  selection?: Selection
}) {
  // The panel's id is a DOM name, so it is built from the two local ids that name a folder: the key
  // itself carries the connection (and its API key), which has no place in an attribute.
  const panel = `home-folder-${agent.bot.id}-${folder.project.id}`
  return (
    <li>
      <TreeRow>
        <Link
          to={`/projects/${agent.bot.id}/${folder.project.id}`}
          state={HOME_STATE}
          replace={replace}
          aria-current={selected ? "page" : undefined}
          onClick={onUnfold}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lead>
            <FolderKanbanIcon className={ICON} />
          </Lead>
          <span className="min-w-0 flex-1 truncate">{folder.project.name}</span>
        </Link>
        <UnreadCount
          n={folder.sessions.filter((row) => sessionUnread(row, clocks.readPoint)).length}
        />
        <button
          type="button"
          className={FOLD}
          aria-expanded={open}
          aria-controls={panel}
          aria-label={`${open ? "Collapse" : "Expand"} ${folder.project.name}`}
          onClick={onToggle}
        >
          <ChevronDownIcon
            className={cn("size-5 transition-transform", open && "rotate-180")}
            aria-hidden
          />
        </button>
      </TreeRow>
      {open && (
        <div id={panel} className="pt-0.5 pl-4">
          {folder.sessions.length ? (
            <RowList data-slot="home-sessions">
              {folder.sessions.map((row) => (
                <li key={row.c.id}>
                  <SessionRow
                    row={row}
                    clocks={clocks}
                    selected={selectedId === row.c.id}
                    replace={replace}
                    selection={selection}
                  />
                </li>
              ))}
            </RowList>
          ) : (
            <p className="px-1 py-2 text-sm text-muted-foreground">No open sessions.</p>
          )}
        </div>
      )}
    </li>
  )
}

/** A chat's row: its title, and the last activity — or the dot, when there is news at the end. */
function ChatRow({
  row,
  clocks,
  live,
  selected,
  replace,
  selection,
}: {
  row: BotListRow
  clocks: RowClocks
  /** What the host says of this chat's run: a run started on another device is in flight here too. */
  live?: LiveRunStatus
  selected?: boolean
  replace?: boolean
  selection?: Selection
}) {
  const unread = threadUnread(row, clocks.readPoint)
  // What the chat is doing, before what it has not been read: a question or an approval it waits on,
  // then a reply still arriving here or a run the host reports, then news, the pin, the dotted circle.
  const waiting = Boolean(row.needs)
  const working = runInFlight(live, { streaming: row.streaming, waiting })
  return (
    <ItemRow
      lead={
        <Lead>
          <Mark mark={homeMark({ working, waiting, unread, pinned: row.pinned })} />
        </Lead>
      }
      center
      tight
      title={row.title}
      when={homeAge(row.latest ?? row.at, clocks.now)}
      endColumn
      selected={selected}
      {...picksOf(selection, row.id)}
      link={{ to: `/c/${row.id}`, state: HOME_STATE, replace }}
    />
  )
}

/**
 * The props a tree row takes from the screen's selection, or none at all where the screen offers
 * none: one rule for a chat's row and a session's, so the two cannot enter the mode differently.
 *
 * The pick keeps a bare glyph's measure here: Home's tree draws 16px marks, not discs, so a check the
 * size of a bot's picture would shout over every row it stands on.
 */
function picksOf(selection: Selection | undefined, id: string) {
  if (!selection) return {}
  return {
    selecting: selection.picking,
    picked: selection.has(id),
    onPick: () => selection.toggle(id),
    onHold: () => selection.start(id),
    pickSize: "glyph" as const,
  }
}

/** A session's row, drawn as a chat's: the same title, the same end, a code mark in the disc. */
function SessionRow({
  row,
  clocks,
  selected,
  replace,
  selection,
}: {
  row: HomeFolder["sessions"][number]
  clocks: RowClocks
  selected?: boolean
  replace?: boolean
  selection?: Selection
}) {
  const unread = sessionUnread(row, clocks.readPoint)
  // What the row is doing leads it, and the pin stands under it: a run in flight, a question waiting
  // for the reader, news, its green pull request, the reader's pin, else the dotted circle of rest.
  const mark = homeMark({
    working: row.state === "working",
    waiting: sessionNeeds(row),
    unread,
    ready: row.state === "ready",
    pinned: Boolean(row.c.pinned),
  })
  return (
    <ItemRow
      lead={
        <Lead>
          <Mark mark={mark} />
        </Lead>
      }
      center
      tight
      title={row.c.title}
      when={homeAge(lastActivityAt(row.c), clocks.now)}
      endColumn
      selected={selected}
      {...picksOf(selection, row.c.id)}
      link={{ to: `/c/${row.c.id}`, state: HOME_STATE, replace }}
    />
  )
}
