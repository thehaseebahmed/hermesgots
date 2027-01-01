import os from "node:os"
import path from "node:path"
import { safeChildPath } from "../model/ids.ts"

export function defaultGotsHome(): string {
  const override = process.env.GOTS_HOME?.trim()
  if (override) return path.resolve(override)
  return path.join(os.homedir(), ".gots")
}

export function configPath(home: string): string {
  return path.join(home, "config.json")
}

export function keysPath(home: string): string {
  return path.join(home, "keys.json")
}

export function lockPath(home: string): string {
  return path.join(home, "service.lock")
}

export function accessLogPath(home: string): string {
  return path.join(home, "logs", "access.log")
}

export function chatsWorkDir(home: string, sessionId: string): string {
  return safeChildPath(chatsRoot(home), sessionId)
}

export function profileDir(home: string, profileName: string): string {
  return safeChildPath(path.join(home, "profiles"), profileName)
}

export function chatsPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "chats.json")
}

export function readsPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "reads.json")
}

export function idempotencyPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "idempotency.json")
}

export function queuePath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "queue.json")
}

/** The background jobs at work in a profile's chats, for the next service process to account for. */
export function backgroundJobsPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "background-jobs.json")
}

/** A profile's A2A door: its peer token, the project its tasks run in, its peers and pushes. */
export function a2aPath(home: string): string {
  return path.join(home, "a2a.json")
}

/** Projects are the machine's folders, so every profile reads the one list. */
export function projectsPath(home: string): string {
  return path.join(home, "projects.json")
}

export function projectsLockPath(home: string): string {
  return path.join(home, "projects.lock")
}

/** Where projects were kept per profile before they were shared; read once to carry them over. */
export function legacyProjectsPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "projects.json")
}

export function profilesRoot(home: string): string {
  return path.join(home, "profiles")
}

export function workspacesPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "workspaces.json")
}

export function closesPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "closes.json")
}

export function jobsPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "jobs.json")
}

export function worktreesRoot(home: string): string {
  return path.join(home, "worktrees")
}

export function worktreePath(
  home: string,
  projectSlug: string,
  sessionSlug: string,
  repoName: string,
): string {
  return path.join(
    safeChildPath(safeChildPath(worktreesRoot(home), projectSlug), sessionSlug),
    repoName,
  )
}

export function sessionsRoot(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "sessions")
}

export function sessionDir(home: string, profileName: string, sessionId: string): string {
  return safeChildPath(sessionsRoot(home, profileName), sessionId)
}

export function sessionMetaPath(home: string, profileName: string, sessionId: string): string {
  return path.join(sessionDir(home, profileName, sessionId), "meta.json")
}

export function sessionRowsPath(home: string, profileName: string, sessionId: string): string {
  return path.join(sessionDir(home, profileName, sessionId), "rows.jsonl")
}

/** The helpers (subagents) a chat set to work, with how far each got. */
export function sessionHelpersPath(home: string, profileName: string, sessionId: string): string {
  return path.join(sessionDir(home, profileName, sessionId), "helpers.json")
}

export function runsRoot(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "runs")
}

export function runDir(home: string, profileName: string, runId: string): string {
  return safeChildPath(runsRoot(home, profileName), runId)
}

export function runMetaPath(home: string, profileName: string, runId: string): string {
  return path.join(runDir(home, profileName, runId), "meta.json")
}

export function runEventsPath(home: string, profileName: string, runId: string): string {
  return path.join(runDir(home, profileName, runId), "events.jsonl")
}

export function syncDir(home: string): string {
  return path.join(home, "sync")
}

export function syncGroupPath(home: string): string {
  return path.join(syncDir(home), "group.json")
}

export function syncMembersPath(home: string): string {
  return path.join(syncDir(home), "members.json")
}

export function syncDocPath(home: string, name: string): string {
  return path.join(syncDir(home), "docs", `${name}.json`)
}

/** Where Gots's chats without a project run: one folder per session, the agent's cwd. */
export function chatsRoot(home: string): string {
  return path.join(home, "chats")
}

/** The files a profile's users attached, one folder per session. */
export function attachmentsRoot(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "attachments")
}

export function attachmentsDir(home: string, profileName: string, sessionId: string): string {
  return safeChildPath(attachmentsRoot(home, profileName), sessionId)
}

/** Files a session made for the user (screenshots, reports), one folder per session. */
export function sessionFilesRoot(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "files")
}

export function sessionFilesDir(home: string, profileName: string, sessionId: string): string {
  return safeChildPath(sessionFilesRoot(home, profileName), sessionId)
}

/** The host's secret for signing media URLs, made on first use. */
export function mediaKeyPath(home: string): string {
  return path.join(home, "media-key")
}

/** A profile's notification targets: browser subscriptions, its mute and face, and ntfy. */
export function pushPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "push.json")
}

/** A profile's account-minted host credential, for the Android relay (ADR 0295). */
export function accountPath(home: string, profileName: string): string {
  return path.join(profileDir(home, profileName), "account.json")
}
