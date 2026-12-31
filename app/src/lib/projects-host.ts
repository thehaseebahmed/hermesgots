/**
 * The project routes of a bot's Gots plugin: the server's projects and what changes them, the host's
 * GitHub account and repositories, a project's files, usage and issues ready for the bot, and the
 * pull requests of the sessions a board draws. Every answer is read by `lib/project-board.ts`.
 */
import {
  libraryIn,
  prsBatchIn,
  projectIn,
  projectsIn,
  readyIssuesIn,
  usageIn,
} from "@/lib/project-board"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"

/** The features each part of the screen needs from the host's `/info`. */
export const PROJECT_FEATURES = {
  list: "projects",
  agents: "project_agents",
  repos: "project_repos",
  usage: "project_usage",
  github: "github",
  library: "library",
  prs: "prs_batch",
  issues: "project_tasks",
  media: "media_url",
} as const

const at = (id: string, route = "") => `/projects/${encodeURIComponent(id)}${route}`

export async function listProjects(host: HostConnection, signal?: AbortSignal) {
  return projectsIn(await pluginCall(host, "/projects", { signal }))
}

/** Starts a project; the plugin clones its repositories in the background. */
export async function createProject(
  host: HostConnection,
  project: { name: string; description?: string; repos: string[] },
) {
  return projectIn(await pluginCall(host, "/projects", { body: project }))
}

/** Starts a failed project's clones over. */
export async function retryProject(host: HostConnection, id: string) {
  await pluginCall(host, at(id, "/retry"), { body: {} })
}

/** Renames a project, changes what it's for, archives or restores it, or pins it. */
export async function updateProject(
  host: HostConnection,
  id: string,
  fields: { name?: string; description?: string; archived?: boolean; pinned?: boolean },
) {
  await pluginCall(host, at(id), { body: fields })
}

/** Sets exactly which agents (profile names) are attached to a project. */
export async function setProjectAgents(host: HostConnection, id: string, agents: string[]) {
  await pluginCall(host, at(id, "/agents"), { body: { agents } })
}

/** Clones another repository into a project, in the background. */
export async function addProjectRepo(host: HostConnection, id: string, repo: string) {
  await pluginCall(host, at(id, "/repos"), { body: { repo } })
}

/** Takes a repository out of a project; the plugin deletes its clone in the background. */
export async function removeProjectRepo(host: HostConnection, id: string, repo: string) {
  await pluginCall(host, at(id, "/repos/remove"), { body: { repo } })
}

/** Forgets a project. Its folders stay on the host, except one still being made, which is wiped. */
export async function deleteProject(host: HostConnection, id: string) {
  await pluginCall(host, at(id, "/remove"), { body: {} })
}

export async function readProjectUsage(host: HostConnection, id: string, signal?: AbortSignal) {
  return usageIn(await pluginCall(host, at(id, "/usage"), { signal }))
}

export async function readProjectLibrary(host: HostConnection, id: string, signal?: AbortSignal) {
  return libraryIn(await pluginCall(host, at(id, "/library"), { signal }))
}

export async function readReadyIssues(host: HostConnection, id: string, signal?: AbortSignal) {
  return readyIssuesIn(await pluginCall(host, at(id, "/tasks"), { signal }))
}

/** How far a session's to-do list has got, or undefined when it has none. */
export async function readSessionProgress(
  host: HostConnection,
  session: string,
  signal?: AbortSignal,
): Promise<{ done: number; total: number } | undefined> {
  const body = await pluginCall<{ progress?: { done?: unknown; total?: unknown } }>(
    host,
    `/sessions/${encodeURIComponent(session)}/todos`,
    { signal },
  )
  const done = body.progress?.done
  const total = body.progress?.total
  if (
    typeof done !== "number" ||
    typeof total !== "number" ||
    !Number.isInteger(done) ||
    !Number.isInteger(total) ||
    done < 0 ||
    total <= 0 ||
    done > total
  )
    return undefined
  return { done, total }
}

/** Every named session's pull requests in one read. */
export async function readSessionPrs(
  host: HostConnection,
  sessions: string[],
  signal?: AbortSignal,
) {
  if (!sessions.length) return {}
  const query = new URLSearchParams(sessions.map((id) => ["session", id]))
  return prsBatchIn(await pluginCall(host, `/prs?${query}`, { signal }))
}

export interface GitHubAccount {
  connected: boolean
  login?: string
  error?: string
}

/** The GitHub account on the bot's host, which lists and clones the repositories. */
export async function readGitHub(host: HostConnection, signal?: AbortSignal) {
  const body = await pluginCall<Record<string, unknown>>(host, "/github", { signal })
  return {
    connected: body.connected === true,
    login: typeof body.login === "string" ? body.login : undefined,
    error: typeof body.error === "string" ? body.error : undefined,
  } satisfies GitHubAccount
}

/** The host account's repositories, most recently pushed first. */
export async function listGitHubRepos(host: HostConnection, signal?: AbortSignal) {
  const body = await pluginCall<{ repos?: unknown }>(host, "/github/repos", { signal })
  return (Array.isArray(body.repos) ? body.repos : []).flatMap((raw) => {
    const name = (raw as { full_name?: unknown } | null)?.full_name
    return typeof name === "string" ? [name] : []
  })
}
