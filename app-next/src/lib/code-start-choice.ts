/**
 * What a bot's New code session screen remembers on this device: the project the reader last
 * selected there, and each project's last set of repositories. The key names the bot and the
 * record names its projects, so two bots and two projects keep their own choices.
 *
 * A remembered project the bot no longer has ready is not an opening pick, and remembered paths
 * are narrowed to the repositories the project still has so a removed repository cannot come
 * back. When nothing usable is remembered, the screen opens on the first ready project with every
 * repository chosen.
 */
import { readLocal, writeLocal } from "./local.ts"

export interface CodeStartChoice {
  projectId?: string
  /** Folder paths chosen for a project, by project id. */
  repos: Record<string, string[]>
}

const KEY = "code-start"

const empty = (): CodeStartChoice => ({ repos: {} })

/** This bot's remembered start choice. */
export function readCodeStart(botId: string): CodeStartChoice {
  try {
    const raw: unknown = JSON.parse(readLocal(`${KEY}:${botId}`) ?? "null")
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return empty()
    const stored = raw as { projectId?: unknown; repos?: unknown }
    const projectId =
      typeof stored.projectId === "string" && stored.projectId ? stored.projectId : undefined
    const repos: Record<string, string[]> = {}
    if (stored.repos && typeof stored.repos === "object" && !Array.isArray(stored.repos)) {
      for (const [id, paths] of Object.entries(stored.repos as Record<string, unknown>)) {
        if (Array.isArray(paths) && paths.every((path) => typeof path === "string"))
          repos[id] = [...new Set(paths)]
      }
    }
    return projectId ? { projectId, repos } : { repos }
  } catch {
    return empty()
  }
}

export function saveCodeStart(botId: string, next: CodeStartChoice): void {
  const clean: CodeStartChoice = {
    ...(next.projectId ? { projectId: next.projectId } : {}),
    repos: next.repos,
  }
  writeLocal(`${KEY}:${botId}`, JSON.stringify(clean))
}

/** The project the screen opens on: the remembered one while it can start, else the first ready one. */
export function chosenProject(
  choice: CodeStartChoice,
  ready: readonly { id: string }[],
): string | undefined {
  const remembered = choice.projectId
  return (
    (remembered && ready.some((project) => project.id === remembered) ? remembered : undefined) ??
    ready[0]?.id
  )
}

/**
 * The repositories open for a project: its remembered ones still present, every one it has where
 * none is remembered or whose remembered paths all went, and none where every one was switched off.
 */
export function chosenRepos(
  choice: CodeStartChoice,
  projectId: string,
  available: readonly string[],
): string[] {
  const remembered = choice.repos[projectId]
  if (remembered === undefined) return [...available]
  if (remembered.length === 0) return []
  const kept = available.filter((path) => remembered.includes(path))
  return kept.length ? kept : [...available]
}

/** The repositories after one pill is tapped, in the project's order. */
export function toggleRepo(
  available: readonly string[],
  chosen: readonly string[],
  path: string,
): string[] {
  const next = chosen.includes(path) ? chosen.filter((one) => one !== path) : [...chosen, path]
  return available.filter((one) => next.includes(one))
}
