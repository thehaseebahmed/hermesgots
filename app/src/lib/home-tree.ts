/**
 * Home's tree, as one rule: the rooms at its top, and every enabled bot as an agent whose projects
 * stand alphabetically before its chats, which stand by the last activity they had (ADR 0236).
 *
 * The screen draws exactly this, and nothing here reads a store: the four reads Home already makes —
 * bots, chat rows, projects and sessions — are handed in, so the order, the fold and the search are
 * unit-tested with seeded rows and no DOM. Only pure modules are imported, and the two heavy ones
 * (a project session's row and a bot's record) are read for a type alone, which type stripping
 * erases.
 */
import { hasNews, lastActivityAt, type ReadPoint } from "./session-work.ts"
import { closedAs } from "./code-filter.ts"
import { bandRank, sessionBand } from "./item-groups.ts"
import { chatBand, compareChatOrder, pinnedBand, type BotListRow } from "./chat-list.ts"
import { botGroups } from "./bot-groups.ts"
import { botName } from "./bot-name.ts"
import { connectionKey } from "./connection.ts"
import { byName } from "./compare.ts"
import type { HostBot } from "./host-peers-pure.ts"
import { matchRank } from "./fuzzy.ts"
import type { BotSort, Profile } from "./db.ts"
import type { HermesProject, LiveRunStatus } from "./hermes.ts"
import type { ProjectRow } from "./project-list.ts"
import type { SessionRow } from "./code.ts"
import { BOT_SORTS, sortBots, type BotRank } from "./bot-sort.ts"
import type { Sort } from "./sort.ts"

/** The least a session row must say to be folded: its record, where it stands, and its project key. */
type HomeSession = Pick<SessionRow, "c" | "key" | "project" | "state">

/** One project of an agent, with the open sessions it holds in the order Code draws them. */
export interface HomeFolder {
  key: string
  project: HermesProject
  sessions: HomeSession[]
}

/**
 * One bot of Home, and the work it holds. `waiting` and `unread` are what its head counts, and
 * `latest` is the newest chat it has, which is what the sidebar's bot sort ranks it by.
 */
export interface HomeAgent extends BotRank {
  bot: Profile
  threads: BotListRow[]
  projects: HomeFolder[]
  /** Its chats and rooms that need the reader. */
  waiting: number
  /** Its chats past their read point, where a row's dot says there is news. */
  unread: number
  latest?: { updatedAt: number }
}

export interface HomeTree {
  rooms: BotListRow[]
  agents: HomeAgent[]
}

/**
 * Home as it stands: the rooms lifted out of the bot rows, then each bot with its projects and its
 * chats. A row the reader archived is no row of Home, and neither is a session they closed — the
 * screens that own those marks keep them.
 */
export function homeTree({
  bots,
  rows,
  projects,
  sessions,
  readPoint,
  sort = BOT_SORTS[0] as Sort<BotSort>,
  runs = {},
}: {
  bots: readonly Profile[]
  rows: readonly BotListRow[]
  projects: readonly ProjectRow[]
  sessions: readonly HomeSession[]
  readPoint: ReadPoint
  sort?: Sort<BotSort>
  /** What the host says of each run, by the session a chat answers at: one read for the tree. */
  runs?: Record<string, LiveRunStatus>
}): HomeTree {
  const live = rows.filter((row) => !row.archived)
  // A room is nobody's chat and lists in every bot its roster seats it, so it is one row of Home
  // whatever carried it here: the first keeps the place, the rest are the same room said again.
  const rooms = dedupe(live.filter((row) => Boolean(row.room))).sort((a, b) =>
    compareChatOrder(a, b, "latest"),
  )
  const agents = sortBots(
    bots.map((bot): HomeAgent => {
      const mine = live.filter((row) => row.bot.id === bot.id && !row.main)
      const threads = mine
        .filter((row) => !row.room)
        // The ladder every list of chats reads: a pin, a wait, a run, then the rest, each band by
        // the newest word it holds.
        .sort((a, b) =>
          compareChatOrder(a, b, "latest", (row) =>
            pinnedBand(row.pinned, chatBand(row, row.session ? runs[row.session] : undefined)),
          ),
        )
      const folders = foldersOf(bot, projects, sessions)
      const unread = mine.filter((row) => threadUnread(row, readPoint)).length
      return {
        bot,
        label: botName(bot),
        threads,
        projects: folders,
        waiting: mine.filter((row) => Boolean(row.needs)).length,
        // Every unread thing under the agent: its chats and the sessions its folders hold.
        unread:
          unread +
          folders.reduce(
            (sum, folder) =>
              sum + folder.sessions.filter((row) => sessionUnread(row, readPoint)).length,
            0,
          ),
        // The sidebar's bot sort ranks a bot by its newest chat, whatever the tree's bands do to the
        // order it is read in.
        ...(threads.length ? { latest: { updatedAt: Math.max(...threads.map(clockOf)) } } : {}),
      }
    }),
    sort,
  )
  return { rooms, agents }
}

/**
 * The projects one bot holds, alphabetical, each with the open sessions its folders carry. Every
 * project stands, one with no session included: a folder is the project, not a filter over its work.
 * A session whose project this device's copy no longer holds still stands under its key, named by
 * the session's own project where it carries one.
 */
function foldersOf(
  bot: Profile,
  projects: readonly ProjectRow[],
  sessions: readonly HomeSession[],
): HomeFolder[] {
  const mine = sessions.filter(
    (row) => row.c.profileId === bot.id && !row.c.archived && !closedAs(row.c),
  )
  const byKey = new Map<string, HomeSession[]>()
  for (const row of mine) {
    const held = byKey.get(row.key)
    if (held) held.push(row)
    else byKey.set(row.key, [row])
  }
  const folders = new Map<string, HomeFolder>()
  for (const row of projects) {
    if (row.project.archived) continue
    if (connectionKey(row.profile) !== connectionKey(bot)) continue
    folders.set(row.key, { key: row.key, project: row.project, sessions: byKey.get(row.key) ?? [] })
  }
  for (const [key, rows] of byKey) {
    if (folders.has(key) || !rows[0]?.project) continue
    folders.set(key, { key, project: rows[0].project, sessions: rows })
  }
  return [...folders.values()]
    .map((folder) => ({ ...folder, sessions: orderSessions(folder.sessions) }))
    .sort((a, b) => byName(a.project.name, b.project.name) || (a.key < b.key ? -1 : 1))
}

/** A folder's order: the ladder every list of chats and sessions reads, then Code's last activity. */
function orderSessions(rows: HomeSession[]): HomeSession[] {
  const band = (row: HomeSession) =>
    bandRank(pinnedBand(Boolean(row.c.pinned), sessionBand(row.state)))
  return [...rows].sort(
    (a, b) =>
      band(a) - band(b) || lastActivityAt(b.c) - lastActivityAt(a.c) || (a.c.id < b.c.id ? -1 : 1),
  )
}

function dedupe(rows: readonly BotListRow[]): BotListRow[] {
  const seen = new Set<string>()
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))
}

/** The clock a chat row is ranked by where the list reads the one every message moves. */
function clockOf(row: BotListRow): number {
  return row.latest ?? row.at
}

/**
 * How old a row is, in the tree's own short hand: under a minute is `<1m`, then minutes, hours, days
 * and years — months in days, since a month is only a word for thirty of them. A clock ahead of now
 * (this device's own, a host a minute fast) is a minute old rather than a negative one.
 */
export function homeAge(at: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  if (seconds < 60) return "<1m"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 365) return `${days}d`
  return `${Math.floor(days / 365)}y`
}

/** Whether a chat's row wears the unread dot: the one rule every list's dot asks (`chat-news.ts`). */
export function threadUnread(row: BotListRow, readPoint: ReadPoint): boolean {
  return hasNews(row.newsAt ?? 0, readPoint(row.id))
}

/**
 * Whether a session's row wears the dot: the record's own clock is later than the point it was read
 * to. A coding session's clock is its activity (ADR 0046) — the Code list's own row reads
 * `lastActivityAt`, a pull request's move included — and a chat's dot is its own `newsAt`
 * (`threadUnread` above, ADR 0267).
 */
export function sessionUnread(row: HomeSession, readPoint: ReadPoint): boolean {
  return hasNews(row.c.updatedAt, readPoint(row.c.id))
}

/** Whether a session is the one asking for the reader, which wear the dot in its warning tone. */
export function sessionNeeds(row: HomeSession): boolean {
  return row.state === "waiting"
}

/** What leads a Home row, as one of six marks. */
export type HomeMark = "working" | "waiting" | "unread" | "ready" | "pinned" | "idle"

/**
 * The mark a Home row leads with, top rule winning: a run in flight, a wait on the reader, news this
 * device has not read, a pull request that is green, the reader's own pin, and the dotted circle a
 * row at rest wears.
 *
 * One answer for a chat's row and a session's row, so the two cannot order the same facts
 * differently, and the pin stands under every mark a row earns — the order `ItemRow` already gives
 * the pin at a row's end — so pinning a chat never hides a question, a run or news. News comes
 * before the pull request's arrow because a folder's unread count promises a dot on the row beneath
 * it, and a session that has just been read wears the arrow from then on.
 */
export function homeMark(facts: {
  /** A run of the row is in flight: the loader. */
  working?: boolean
  /** A question, an approval or a plan waits on the reader: the alert. */
  waiting?: boolean
  /** News past this device's read point: the dot. */
  unread?: boolean
  /** An open pull request with nothing wrong: its own arrow. */
  ready?: boolean
  /** Pinned by the reader: the pin. */
  pinned?: boolean
}): HomeMark {
  if (facts.working) return "working"
  if (facts.waiting) return "waiting"
  if (facts.unread) return "unread"
  if (facts.ready) return "ready"
  if (facts.pinned) return "pinned"
  return "idle"
}

/** What a search opens on its way to a match, whichever of the two branches it had to walk into. */
export interface HomeReveal {
  agents: string[]
  projects: string[]
}

/**
 * Home narrowed by the reader's words, with the branches a match sits in named so the screen opens
 * them for the search. A bot whose own name matches keeps all of its work; a match below it keeps the
 * bot, its folder and its chats that answered. An empty search is the whole tree and nothing to
 * reveal — a search is a look, never an edit of the set the reader arranged.
 */
export function narrowHome(tree: HomeTree, query: string): { tree: HomeTree; reveal: HomeReveal } {
  const words = query.trim()
  if (!words) return { tree, reveal: { agents: [], projects: [] } }
  const hit = (...fields: (string | undefined)[]) => matchRank(words, fields) > 0
  const reveal: HomeReveal = { agents: [], projects: [] }
  const rooms = tree.rooms.filter((row) => hit(row.title, row.line, row.botName, row.room?.names))
  const agents = tree.agents.flatMap((agent): HomeAgent[] => {
    const botHit = hit(agent.label)
    const threads = botHit ? agent.threads : agent.threads.filter((row) => hit(row.title, row.line))
    const projects = botHit
      ? agent.projects
      : agent.projects.flatMap((folder): HomeFolder[] => {
          const projectHit = hit(folder.project.name, folder.project.description ?? undefined)
          const sessions = projectHit
            ? folder.sessions
            : folder.sessions.filter((row) => hit(row.c.title))
          return projectHit || sessions.length ? [{ ...folder, sessions }] : []
        })
    if (!botHit && !threads.length && !projects.length) return []
    reveal.agents.push(agent.bot.id)
    for (const folder of projects) reveal.projects.push(folder.key)
    return [{ ...agent, threads, projects }]
  })
  return { tree: { rooms, agents }, reveal }
}

/** The agents one host serves, under the heading Home draws over them. */
export interface HomeHost {
  /** The host's key (`hostKeys`); empty for an ungrouped Home and for bots with no address. */
  key: string
  /** The host as a list names it (ADR 0148's ladder); "Agents" where Home is not grouped. */
  label: string
  agents: HomeAgent[]
}

const AGENTS = "Agents"

/**
 * Home's agents under their headings, always as a list of groups so the screen draws one way:
 * a single "Agents" group where one host serves every bot, else a group per host, ordered by name,
 * with agents keeping their own order and any bot with no host in a trailing "Agents".
 * `bots` decides whether to group and `agents` is what is drawn (ADR 0249).
 *
 * It is `botGroups` with Home's row around each bot, so the heading a tree draws and the heading a
 * picker draws are one rule (ADR 0258); "Agents" is the tree's own word for a group with no host.
 */
export function homeHosts(bots: readonly HostBot[], agents: readonly HomeAgent[]): HomeHost[] {
  if (!agents.length) return []
  const byId = new Map(agents.map((agent) => [agent.bot.id, agent]))
  return botGroups(
    agents.map((agent) => agent.bot),
    { peers: bots },
  ).map((group) => ({
    key: group.key,
    label: group.label ?? AGENTS,
    agents: group.bots.flatMap((bot) => byId.get(bot.id) ?? []),
  }))
}
