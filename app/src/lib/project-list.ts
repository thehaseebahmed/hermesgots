/**
 * A project's row, and the band's order: the key bots on one server share a project by, the repos a
 * row names, the rows every connection that answered makes, what each pill keeps and says when it
 * keeps nothing, and the words a search finds a row by. The Projects screen draws exactly this, so an
 * order or a row that went wrong is read here with a seeded project and no DOM (AGENTS.md's unit
 * tier).
 *
 * Only relative pure modules and type-only imports, so `node --experimental-strip-types` loads it
 * without the app's alias or a store behind it.
 */
import type { Profile } from "./db.ts"
import type { HermesProject, HermesProjectFolder } from "./hermes.ts"
import { keptBy } from "./chat-list.ts"
import { connectionKey, hostTargets } from "./connection.ts"
import { filterByFuzzy } from "./fuzzy.ts"

/** A project by its server and id: bots on one server share its projects. */
export const projectKey = (server: { baseUrl: string; apiKey: string }, projectId: string) =>
  `${connectionKey(server)}\n${projectId}`

export function folderName(folder: HermesProjectFolder) {
  return (
    folder.repo ?? folder.label ?? folder.path.split(/[\\/]/).filter(Boolean).at(-1) ?? folder.path
  )
}

export interface ProjectRow {
  key: string
  profile: Profile
  project: HermesProject
  at: number
}

function foldersOn(project: HermesProject) {
  const repos = project.folders.filter((folder) => folder.git)
  return { git: repos.length > 0, folders: repos.length ? repos : project.folders }
}

/** The project's git repos (its folders when none is a repo), as the row's line names them. */
export function reposOf(project: HermesProject) {
  const { git, folders } = foldersOn(project)
  return { git, names: folders.map(folderName).join(", ") }
}

/**
 * Every answered connection's projects as rows: bots that share a server see the same projects, so the
 * first bot of a connection keeps them and a twin bot adds nothing — `hostTargets`' rule, asked here
 * so this list and every screen that merges one across bots cannot disagree about who a twin is.
 */
export function rowsOf(
  profiles: readonly Profile[],
  lists: ReadonlyMap<string, HermesProject[]>,
): ProjectRow[] {
  const rows = new Map<string, ProjectRow>()
  for (const profile of hostTargets(profiles.filter((bot) => !bot.disabled))) {
    for (const project of lists.get(connectionKey(profile)) ?? []) {
      const key = projectKey(profile, project.id)
      rows.set(key, {
        key,
        profile,
        project,
        at: project.lastActiveAt ?? project.createdAt,
      })
    }
  }
  return [...rows.values()]
}

/**
 * One flat band in Chat's order (G3): the pinned projects first, `pinnedAt` ascending so the oldest
 * pin is on top, then the rest by when they last moved, newest first — and a tie on both by key, so
 * two devices draw the same order. A project is pinned by carrying the clock, as the row's pin line
 * reads it; nothing here is grouped by state.
 */
export function orderProjects(rows: readonly ProjectRow[]) {
  return [...rows].sort((a, b) => {
    const aPin = a.project.pinnedAt
    const bPin = b.project.pinnedAt
    const pinned = Number(bPin !== undefined) - Number(aPin !== undefined)
    if (pinned) return pinned
    if (aPin !== undefined && bPin !== undefined) {
      const pin = aPin - bPin
      if (pin) return pin
    }
    return b.at - a.at || (a.key < b.key ? -1 : 1)
  })
}

export type ProjectFilter = "all" | "archived"

/**
 * The pills, each with the words it wears and the sentence it says when it keeps nothing. A pill and
 * its emptiness are worded together here rather than on the screen, as a chat's are in `chat-list.ts`.
 */
export const PROJECT_FILTERS: readonly { key: ProjectFilter; label: string; empty: string }[] = [
  { key: "all", label: "All", empty: "No projects yet." },
  { key: "archived", label: "Archived", empty: "No archived projects." },
]

/**
 * The rows one pill keeps: the archive mark's one rule, `keptBy` from `chat-list.ts` — Archived keeps
 * an archived project and every other pill, All included, drops one. A pill narrows the band and
 * never re-orders it, since it is handed the screen's order.
 */
export function filterProjectRows(
  rows: readonly ProjectRow[],
  filter: ProjectFilter,
): ProjectRow[] {
  return rows.filter((row) => keptBy(filter, row.project))
}

export function emptyProjects(filter: ProjectFilter) {
  return (PROJECT_FILTERS.find((entry) => entry.key === filter) ?? PROJECT_FILTERS[0]).empty
}

/**
 * A row's words, as the search reads them: the project's name, its description, the repos its own line
 * names — the git ones, else every folder — and, where the screen handed them over, the name of the bot
 * that holds it, which the row says nowhere and so is the only way to find a project by its bot
 * (`chat-rows.ts` says the same of a chat).
 */
function wordsIn(row: ProjectRow, names: Map<string, string> | undefined) {
  const { folders } = foldersOn(row.project)
  return [
    row.project.name,
    row.project.description ?? "",
    ...folders.map(folderName),
    names?.get(row.profile.id),
  ]
}

/**
 * The band narrowed by the reader's words (G1), in the band's own order: `filterByFuzzy` over what each
 * row says — its name, its description, its repos and, where `names` is passed, its bot — so a project
 * is found by any of them. A caller with no names to hand searches the project's own facts only,
 * which is what a row composed without a bot read can honestly be found by.
 *
 * It narrows the band it is handed and never re-orders it: the screen has already put it in order, and
 * the ranks `filterByFuzzy` answers with are folded back onto that one (ADR 0097's matcher, this
 * list's rule).
 */
export function projectList(
  rows: readonly ProjectRow[],
  query: string,
  labels?: Map<string, string>,
) {
  const kept = new Set(filterByFuzzy(rows, query, (row) => wordsIn(row, labels)))
  return rows.filter((row) => kept.has(row))
}
