import { randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { readdir, realpath, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import type { PermissionMode } from "../agents/types.ts"
import { workspacePrompt, type PromptWorkspace } from "../prompts/gots.ts"
import {
  checkWorktreeClean,
  createWorktree,
  deleteBranchIfAt,
  deleteMergedBranch,
  detectBaseBranch,
  detectOriginRepo,
  excludeFromGit,
  gitErrorMessage,
  isGitRepo,
  pickUniqueBranch,
  randomBranchSlug,
  removeWorktree,
  resolveStartPoint,
  slugify,
} from "../git/git.ts"
import type { Clock } from "../model/runs.ts"
import { SCHEMA_VERSION } from "../model/types.ts"
import {
  ensurePrivateDir,
  readSchemaJson,
  withFileLock,
  writeJsonAtomic,
  WriteQueue,
} from "../store/fs.ts"
import {
  closesPath,
  legacyProjectsPath,
  profilesRoot,
  projectsLockPath,
  projectsPath,
  sessionFilesDir,
  workspacesPath,
  worktreePath,
} from "../store/paths.ts"

export type WorkspaceMode = "plan" | "accept_edits" | "auto"

export class ProjectError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code = "project_error") {
    super(message)
    this.name = "ProjectError"
    this.status = status
    this.code = code
  }
}

export interface ProjectFolderRecord {
  path: string
  label: string | null
  is_primary: boolean
}

export interface ProjectRecord {
  id: string
  slug: string
  name: string
  description: string | null
  created_at: number
  archived: boolean
  pinned_at: number | null
  folders: ProjectFolderRecord[]
}

interface ProjectsFile {
  schema: number
  projects: ProjectRecord[]
}

export interface WorkspaceRepoRecord {
  name: string
  repo_root: string
  path: string
  branch: string
}

export interface WorkspaceRecord {
  session_id: string
  project_id: string
  project_slug: string
  repo_root: string
  path: string
  branch: string
  mode: WorkspaceMode
  plan_pending: boolean
  plan_file: string | null
  created_at: number
  repos: WorkspaceRepoRecord[]
}

interface WorkspacesFile {
  schema: number
  workspaces: Record<string, WorkspaceRecord>
}

const VALID_MODES = new Set<WorkspaceMode>(["plan", "accept_edits", "auto"])

const PLANS_DIR = "plans"

/** The mode a workspace starts in: `auto` when none is given, and never a guess for a typo. */
function parseMode(raw: unknown): WorkspaceMode {
  if (raw === undefined || raw === null) return "auto"
  if (typeof raw === "string" && VALID_MODES.has(raw as WorkspaceMode)) return raw as WorkspaceMode
  throw new ProjectError("Mode must be plan, accept_edits, or auto.", 400, "invalid_request")
}

function repoDirNames(folders: Array<{ path: string; label: string | null }>): string[] {
  const bases = folders.map((f) => path.basename(f.path))
  return folders.map((f, idx) => {
    const base = bases[idx]
    const unique = bases.filter((b) => b === base).length === 1
    return unique ? slugify(base, `repo-${idx + 1}`) : `${slugify(base, "repo")}-${idx + 1}`
  })
}

async function readProjectsFile(home: string): Promise<ProjectsFile> {
  const shared = await readSchemaJson<ProjectsFile>(projectsPath(home), SCHEMA_VERSION)
  if (shared) return shared
  // Projects used to be copied into each profile; the first read gathers those copies.
  const projects: ProjectRecord[] = []
  const names = await readdir(profilesRoot(home)).catch(() => [] as string[])
  for (const name of names.sort()) {
    let legacy: ProjectsFile | null = null
    try {
      legacy = await readSchemaJson<ProjectsFile>(legacyProjectsPath(home, name), SCHEMA_VERSION)
    } catch {
      continue
    }
    for (const project of legacy?.projects ?? []) {
      if (!projects.some((p) => p.id === project.id)) projects.push(project)
    }
  }
  return { schema: SCHEMA_VERSION, projects }
}

/** One change to the shared project list, serialized in this process and across processes. */
async function mutateProjects<T>(
  home: string,
  task: (file: ProjectsFile) => Promise<T>,
): Promise<T> {
  const target = projectsPath(home)
  return sharedQueue.run(target, () =>
    withFileLock(projectsLockPath(home), async () => {
      const file = await readProjectsFile(home)
      const result = await task(file)
      await writeJsonAtomic(target, file)
      return result
    }),
  )
}

async function readWorkspacesFile(home: string, profile: string): Promise<WorkspacesFile> {
  return (
    (await readSchemaJson<WorkspacesFile>(workspacesPath(home, profile), SCHEMA_VERSION)) ?? {
      schema: SCHEMA_VERSION,
      workspaces: {},
    }
  )
}

const sharedQueue = new WriteQueue()

/** Undoes a worktree and branch made moments ago by a request that then failed. */
async function discardNewWorktree(
  repoRoot: string,
  target: string,
  branch: string,
  sha: string,
): Promise<void> {
  if (existsSync(target)) await removeWorktree(repoRoot, target).catch(() => {})
  await deleteBranchIfAt(repoRoot, branch, sha).catch(() => {})
}

export async function addProject(
  home: string,
  input: { paths: string[]; name?: string; description?: string },
): Promise<ProjectRecord> {
  if (!input.paths.length) {
    throw new ProjectError("Provide at least one folder path.", 400, "invalid_request")
  }
  const resolvedPaths: string[] = []
  for (const rawPath of input.paths) {
    const abs = await realpath(path.resolve(rawPath)).catch(() => {
      throw new ProjectError(`Folder not found: ${rawPath}`, 400, "invalid_path")
    })
    const info = await stat(abs)
    if (!info.isDirectory()) {
      throw new ProjectError(`Not a directory: ${rawPath}`, 400, "invalid_path")
    }
    if (!resolvedPaths.includes(abs)) resolvedPaths.push(abs)
  }

  const name = (input.name?.trim() || path.basename(resolvedPaths[0]) || "Project").slice(0, 120)
  const slugBase = slugify(name, "project")
  const nowSec = Math.floor(Date.now() / 1000)
  const id = `proj_${randomUUID().replace(/-/g, "").slice(0, 16)}`

  const record: ProjectRecord = {
    id,
    slug: slugBase,
    name,
    description: input.description?.trim() || null,
    created_at: nowSec,
    archived: false,
    pinned_at: null,
    folders: resolvedPaths.map((p, idx) => ({
      path: p,
      label: path.basename(p) || null,
      is_primary: idx === 0,
    })),
  }

  await mutateProjects(home, async (file) => {
    let n = 2
    while (file.projects.some((p) => p.slug === record.slug)) {
      record.slug = `${slugBase}-${n++}`
    }
    file.projects.push(record)
  })
  return record
}

export async function removeProject(home: string, projectId: string): Promise<boolean> {
  return mutateProjects(home, async (file) => {
    const before = file.projects.length
    file.projects = file.projects.filter((p) => p.id !== projectId)
    return file.projects.length !== before
  })
}

export interface TurnWorkspaceContext {
  cwd: string
  additionalDirectories: string[]
  mode: PermissionMode
  /** The worktree facts a turn's prompt names last. */
  prompt: PromptWorkspace
  /** The base prompt and the session's own facts. */
  instructions: string
}

export class ProjectStore {
  readonly home: string
  #clock: Clock
  #queue = sharedQueue
  #isSessionBusy: (profile: string, sessionId: string) => boolean = () => false
  #branchName: () => string

  constructor(home: string, clock: Clock, branchName: () => string = randomBranchSlug) {
    this.home = home
    this.#clock = clock
    this.#branchName = branchName
  }

  /** Lets closing refuse a session whose turn is still running in its worktree. */
  setBusyCheck(check: (profile: string, sessionId: string) => boolean): void {
    this.#isSessionBusy = check
  }

  async #findProject(_profile: string, projectId: string): Promise<ProjectRecord | undefined> {
    const file = await readProjectsFile(this.home)
    return file.projects.find((p) => p.id === projectId)
  }

  async createProject(input: { name?: unknown; description?: unknown; paths?: unknown }) {
    const paths = input.paths
    if (!Array.isArray(paths) || paths.length === 0) {
      throw new ProjectError("Add at least one folder.", 400, "invalid_request")
    }
    if (!paths.every((p) => typeof p === "string" && path.isAbsolute(p))) {
      throw new ProjectError(
        "This host adds folders already on this computer, by their full path.",
        400,
        "invalid_path",
      )
    }
    if (input.name !== undefined && typeof input.name !== "string") {
      throw new ProjectError("name must be a string.", 400, "invalid_request")
    }
    if (
      input.description !== undefined &&
      input.description !== null &&
      typeof input.description !== "string"
    ) {
      throw new ProjectError("description must be a string.", 400, "invalid_request")
    }
    const record = await addProject(this.home, {
      paths: paths as string[],
      name: input.name as string | undefined,
      description: (input.description as string | null | undefined) ?? undefined,
    })
    return this.#publicProject(record)
  }

  async #publicProject(project: ProjectRecord) {
    const folders = await Promise.all(
      project.folders.map(async (folder) => {
        const exists = existsSync(folder.path)
        const git = exists && isGitRepo(folder.path)
        const repo = git ? await detectOriginRepo(folder.path) : null
        const branch = git ? await detectBaseBranch(folder.path) : null
        return {
          path: folder.path,
          label: folder.label,
          is_primary: folder.is_primary,
          git,
          repo,
          branch,
        }
      }),
    )
    return {
      id: project.id,
      slug: project.slug,
      name: project.name,
      description: project.description,
      created_at: project.created_at,
      last_active: null,
      status: "ready",
      archived: project.archived,
      pinned_at: project.pinned_at,
      folders,
    }
  }

  /** Every folder added with `gots project add`, archived projects' too: what media may serve. */
  async folderPaths(): Promise<string[]> {
    const file = await readProjectsFile(this.home)
    return file.projects.flatMap((project) => project.folders.map((folder) => folder.path))
  }

  async listProjects(_profile: string) {
    const file = await readProjectsFile(this.home)
    const projects = await Promise.all(file.projects.map((project) => this.#publicProject(project)))
    return { object: "gots.projects", projects }
  }

  /**
   * The one project a name or an id names. A caller that is not a person at a prompt (the A2A door,
   * `gots a2a use`) gets one answer or the store's own refusal, never a guess between two matches.
   */
  async resolveProject(_profile: string, nameOrId: unknown) {
    if (typeof nameOrId !== "string" || nameOrId.trim() === "") {
      throw new ProjectError("Name a project, by its id or its name.", 400, "invalid_request")
    }
    const wanted = nameOrId.trim()
    const file = await readProjectsFile(this.home)
    const matches = file.projects.filter(
      (project) => project.id === wanted || project.slug === wanted || project.name === wanted,
    )
    if (matches.length === 0) {
      throw new ProjectError(`No project named ${wanted}.`, 404, "project_not_found")
    }
    if (matches.length > 1) {
      throw new ProjectError(
        `Two projects answer to ${wanted}. Name the one you mean by its id.`,
        409,
        "project_ambiguous",
      )
    }
    const [project] = matches
    if (project.archived) {
      throw new ProjectError(`${project.name} is archived.`, 409, "project_archived")
    }
    return this.#publicProject(project)
  }

  async updateProject(
    _profile: string,
    projectId: string,
    patch: { name?: unknown; description?: unknown; archived?: unknown; pinned?: unknown },
  ): Promise<ProjectRecord> {
    return mutateProjects(this.home, async (file) => {
      const project = file.projects.find((p) => p.id === projectId)
      if (!project) {
        throw new ProjectError("Project not found.", 404, "not_found")
      }
      if (patch.name !== undefined) {
        if (typeof patch.name !== "string" || !patch.name.trim()) {
          throw new ProjectError("Name the project.", 400, "invalid_request")
        }
        project.name = patch.name.trim().slice(0, 120)
      }
      if (patch.description !== undefined) {
        if (patch.description !== null && typeof patch.description !== "string") {
          throw new ProjectError("description must be a string.", 400, "invalid_request")
        }
        project.description =
          typeof patch.description === "string" && patch.description.trim()
            ? patch.description.trim()
            : null
      }
      if (patch.archived !== undefined) {
        if (typeof patch.archived !== "boolean") {
          throw new ProjectError("archived must be true or false.", 400, "invalid_request")
        }
        project.archived = patch.archived
      }
      if (patch.pinned !== undefined) {
        if (typeof patch.pinned !== "boolean") {
          throw new ProjectError("pinned must be true or false.", 400, "invalid_request")
        }
        project.pinned_at = patch.pinned
          ? (project.pinned_at ?? Math.floor(this.#clock.now() / 1000))
          : null
      }
      return project
    })
  }

  #promptFor(profile: string, sessionId: string, record: WorkspaceRecord): PromptWorkspace {
    return {
      branch: record.branch,
      repos: record.repos.map((repo) => ({
        name: repo.name,
        path: repo.path,
        branch: repo.branch,
      })),
      filesDir: sessionFilesDir(this.home, profile, sessionId),
    }
  }

  #instructionsFor(profile: string, sessionId: string, record: WorkspaceRecord): string {
    return workspacePrompt(this.#promptFor(profile, sessionId, record))
  }

  async #blockedReason(profile: string, record: WorkspaceRecord | null): Promise<string | null> {
    if (!record) return null
    const project = await this.#findProject(profile, record.project_id)
    if (!project) return "This project was removed."
    if (project.archived) return "This project is archived."
    for (const repo of record.repos) {
      if (!existsSync(repo.repo_root)) {
        return `Repository folder is missing: ${repo.repo_root}`
      }
      if (!existsSync(repo.path)) {
        return `Worktree folder is missing: ${repo.path}`
      }
    }
    return null
  }

  async getWorkspace(profile: string, sessionId: string) {
    const file = await readWorkspacesFile(this.home, profile)
    const record = file.workspaces[sessionId] ?? null
    return {
      object: "gots.workspace",
      workspace: record,
      instructions: record ? this.#instructionsFor(profile, sessionId, record) : null,
      blocked: await this.#blockedReason(profile, record),
    }
  }

  async ensureWorkspace(
    profile: string,
    sessionId: string,
    input: { projectId?: unknown; mode?: unknown; repos?: unknown },
  ) {
    const wsFilePath = workspacesPath(this.home, profile)
    // One session's requests take turns, so two at once get the same workspace.
    return this.#queue.run(`${wsFilePath}#session:${sessionId}`, () =>
      this.#ensureWorkspace(profile, sessionId, input),
    )
  }

  async #ensureWorkspace(
    profile: string,
    sessionId: string,
    input: { projectId?: unknown; mode?: unknown; repos?: unknown },
  ) {
    const wsFilePath = workspacesPath(this.home, profile)
    const existingFile = await readWorkspacesFile(this.home, profile)
    const existing = existingFile.workspaces[sessionId]
    if (existing) {
      const blocked = await this.#blockedReason(profile, existing)
      if (blocked) {
        throw new ProjectError(blocked, 409, "workspace_blocked")
      }
      if (input.mode !== undefined) {
        existing.mode = parseMode(input.mode)
        await this.#queue.run(wsFilePath, async () => {
          const fresh = await readWorkspacesFile(this.home, profile)
          if (fresh.workspaces[sessionId]) {
            fresh.workspaces[sessionId].mode = existing.mode
            await writeJsonAtomic(wsFilePath, fresh)
          }
        })
      }
      return {
        object: "gots.workspace",
        workspace: existing,
        instructions: this.#instructionsFor(profile, sessionId, existing),
        blocked: null,
      }
    }

    const mode = parseMode(input.mode)
    if (typeof input.projectId !== "string" || !input.projectId.trim()) {
      throw new ProjectError("project_id is required.", 400, "invalid_request")
    }
    const project = await this.#findProject(profile, input.projectId.trim())
    if (!project) {
      throw new ProjectError("This project was removed or does not exist.", 409, "project_missing")
    }
    if (project.archived) {
      throw new ProjectError("This project is archived.", 409, "project_archived")
    }

    let selectedFolders = project.folders
    if (input.repos !== undefined) {
      if (!Array.isArray(input.repos) || !input.repos.every((r) => typeof r === "string")) {
        throw new ProjectError("repos must be a list of folder paths.", 400, "invalid_request")
      }
      const wanted = new Set(input.repos)
      selectedFolders = project.folders.filter((f) => wanted.has(f.path))
      if (selectedFolders.length === 0) {
        throw new ProjectError(
          "None of the requested repositories belong to this project.",
          409,
          "repos_missing",
        )
      }
    }

    for (const folder of selectedFolders) {
      if (!existsSync(folder.path)) {
        throw new ProjectError(`Project folder is missing: ${folder.path}`, 409, "folder_missing")
      }
      if (!isGitRepo(folder.path)) {
        throw new ProjectError(
          `Project folder is not a git repository: ${folder.path}`,
          409,
          "not_git_repo",
        )
      }
    }

    const { branch, slug: sessionSlug } = await pickUniqueBranch(
      selectedFolders.map((f) => f.path),
      this.#branchName(),
    )
    const dirNames = repoDirNames(selectedFolders)
    const repoRecords: WorkspaceRepoRecord[] = []
    const created: Array<{ repoRoot: string; target: string; sha: string }> = []

    for (let i = 0; i < selectedFolders.length; i++) {
      const folder = selectedFolders[i]
      const target = worktreePath(this.home, project.slug, sessionSlug, dirNames[i])
      try {
        await ensurePrivateDir(path.dirname(target))
        const start = await resolveStartPoint(folder.path, await detectBaseBranch(folder.path))
        created.push({ repoRoot: folder.path, target, sha: start.sha })
        await createWorktree(folder.path, target, branch, start.ref)
      } catch (err) {
        // Leave nothing behind: a retry would otherwise take a `-2` name beside the orphans.
        for (const made of created.reverse()) {
          await discardNewWorktree(made.repoRoot, made.target, branch, made.sha)
        }
        throw new ProjectError(
          `Couldn't start a worktree in ${folder.label || path.basename(folder.path)}: ${gitErrorMessage(err)}`,
          409,
          "worktree_failed",
        )
      }
      const originRepo = await detectOriginRepo(folder.path)
      repoRecords.push({
        name: originRepo ?? (folder.label || path.basename(folder.path)),
        repo_root: folder.path,
        path: target,
        branch,
      })
    }

    const record: WorkspaceRecord = {
      session_id: sessionId,
      project_id: project.id,
      project_slug: project.slug,
      repo_root: repoRecords[0].repo_root,
      path: repoRecords[0].path,
      branch,
      mode,
      plan_pending: false,
      plan_file: null,
      created_at: Math.floor(this.#clock.now() / 1000),
      repos: repoRecords,
    }

    await this.#queue.run(wsFilePath, async () => {
      const file = await readWorkspacesFile(this.home, profile)
      file.workspaces[sessionId] = record
      await writeJsonAtomic(wsFilePath, file)
    })

    return {
      object: "gots.workspace",
      workspace: record,
      instructions: this.#instructionsFor(profile, sessionId, record),
      blocked: null,
    }
  }

  /** Changes one session's workspace record, if it has one; returns the record as written. */
  async #mutateWorkspace(
    profile: string,
    sessionId: string,
    change: (record: WorkspaceRecord) => boolean,
  ): Promise<WorkspaceRecord | null> {
    const wsFilePath = workspacesPath(this.home, profile)
    return this.#queue.run(wsFilePath, async () => {
      const file = await readWorkspacesFile(this.home, profile)
      const record = file.workspaces[sessionId]
      if (!record) return null
      if (change(record)) await writeJsonAtomic(wsFilePath, file)
      return record
    })
  }

  async setPlanPending(profile: string, sessionId: string, pending: boolean): Promise<void> {
    await this.#mutateWorkspace(profile, sessionId, (record) => {
      if (record.plan_pending === pending) return false
      record.plan_pending = pending
      return true
    })
  }

  /**
   * Files a plan written in plan mode under `plans/` in the session's worktree, kept out of git,
   * and remembers it on the workspace so the app can offer to start on it.
   */
  async savePlan(profile: string, sessionId: string, plan: string): Promise<string | null> {
    const file = await readWorkspacesFile(this.home, profile)
    const record = file.workspaces[sessionId]
    if (!record || !existsSync(record.path)) return null
    const now = new Date(this.#clock.now())
    const pad = (n: number) => String(n).padStart(2, "0")
    const stamp =
      `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
      `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
    const branchSlug = record.branch.split("/").slice(1).join("/") || "session"
    const planFile = `${PLANS_DIR}/${slugify(branchSlug)}-${stamp}.md`
    await ensurePrivateDir(path.join(record.path, PLANS_DIR))
    await excludeFromGit(record.path, `${PLANS_DIR}/`).catch(() => {})
    const frontMatter = [
      "---",
      `session: ${sessionId}`,
      `branch: ${record.branch}`,
      `created: ${now.toISOString()}`,
      "---",
    ].join("\n")
    await writeFile(path.join(record.path, planFile), `${frontMatter}\n\n${plan.trim()}\n`, {
      encoding: "utf8",
      mode: 0o600,
    })
    await this.#mutateWorkspace(profile, sessionId, (fresh) => {
      fresh.plan_file = planFile
      return true
    })
    return planFile
  }

  async resolveTurnWorkspace(
    profile: string,
    sessionId: string,
  ): Promise<TurnWorkspaceContext | null> {
    const file = await readWorkspacesFile(this.home, profile)
    const record = file.workspaces[sessionId]
    if (!record) return null
    if (this.#runningCloses.has(`${profile}\0${sessionId}`)) {
      throw new ProjectError("This session is closing.", 409, "workspace_closing")
    }
    const blocked = await this.#blockedReason(profile, record)
    if (blocked) {
      throw new ProjectError(blocked, 409, "workspace_unavailable")
    }
    const prompt = this.#promptFor(profile, sessionId, record)
    return {
      cwd: record.path,
      additionalDirectories: record.repos.slice(1).map((r) => r.path),
      mode: record.mode,
      prompt,
      instructions: workspacePrompt(prompt),
    }
  }

  async setMode(profile: string, sessionId: string, rawMode: unknown) {
    if (typeof rawMode !== "string" || !VALID_MODES.has(rawMode as WorkspaceMode)) {
      throw new ProjectError("Mode must be plan, accept_edits, or auto.", 400, "invalid_request")
    }
    const wsFilePath = workspacesPath(this.home, profile)
    const updated = await this.#queue.run(wsFilePath, async () => {
      const file = await readWorkspacesFile(this.home, profile)
      const record = file.workspaces[sessionId]
      if (!record) return null
      record.mode = rawMode as WorkspaceMode
      record.plan_pending = false
      await writeJsonAtomic(wsFilePath, file)
      return record
    })
    if (!updated) return null
    return {
      object: "gots.workspace",
      workspace: updated,
      instructions: this.#instructionsFor(profile, sessionId, updated),
      blocked: await this.#blockedReason(profile, updated),
    }
  }

  #runningCloses = new Map<string, Promise<void>>()

  async #readClosesFile(profile: string): Promise<ClosesFile> {
    return (
      (await readSchemaJson<ClosesFile>(closesPath(this.home, profile), SCHEMA_VERSION)) ?? {
        schema: SCHEMA_VERSION,
        closes: {},
      }
    )
  }

  async #writeCloseRecord(profile: string, row: CloseRecord): Promise<void> {
    const target = closesPath(this.home, profile)
    await this.#queue.run(target, async () => {
      const file = await this.#readClosesFile(profile)
      file.closes[row.session_id] = row
      const entries = Object.values(file.closes)
      if (entries.length > 200) {
        const keep = entries
          .sort((a, b) => (b.ended_at ?? b.started_at) - (a.ended_at ?? a.started_at))
          .slice(0, 200)
        file.closes = Object.fromEntries(keep.map((entry) => [entry.session_id, entry]))
      }
      await writeJsonAtomic(target, file)
    })
  }

  #spawnClose(profile: string, sessionId: string, repos: WorkspaceRepoRecord[]): void {
    const key = `${profile}\0${sessionId}`
    if (this.#runningCloses.has(key)) return
    const task = this.#runClose(profile, sessionId, repos)
      .catch((err) => {
        console.error("[gots] closing a session failed:", err)
      })
      .finally(() => {
        this.#runningCloses.delete(key)
      })
    this.#runningCloses.set(key, task)
  }

  async #runClose(profile: string, sessionId: string, repos: WorkspaceRepoRecord[]): Promise<void> {
    const kept: CloseKeptItem[] = []
    const results: CloseResultItem[] = []
    let error: string | null = null

    try {
      for (const repo of repos) {
        if (!existsSync(repo.path)) {
          results.push({ name: repo.name, removed: true })
          continue
        }
        const baseBranch = existsSync(repo.repo_root)
          ? await detectBaseBranch(repo.repo_root)
          : null
        let check: { clean: boolean; reason?: string }
        try {
          check = await checkWorktreeClean(repo.path, baseBranch)
        } catch (err) {
          check = {
            clean: false,
            reason: err instanceof Error ? err.message : "Could not inspect worktree state.",
          }
        }
        if (!check.clean) {
          const reason = check.reason ?? "Worktree has uncommitted or unpushed work."
          kept.push({ name: repo.name, path: repo.path, reason })
          results.push({ name: repo.name, removed: false, reason })
          continue
        }
        try {
          await removeWorktree(repo.repo_root, repo.path)
          results.push({ name: repo.name, removed: true })
          // Its commits are pushed, so git lets the branch go unless they exist nowhere else.
          await deleteMergedBranch(repo.repo_root, repo.branch).catch(() => {})
        } catch (err) {
          const reason = err instanceof Error ? err.message : "Could not remove worktree."
          kept.push({ name: repo.name, path: repo.path, reason })
          results.push({ name: repo.name, removed: false, reason })
        }
      }

      const wsFilePath = workspacesPath(this.home, profile)
      await this.#queue.run(wsFilePath, async () => {
        const file = await readWorkspacesFile(this.home, profile)
        const record = file.workspaces[sessionId]
        if (!record) return
        if (kept.length === 0) {
          delete file.workspaces[sessionId]
        } else {
          // Keep only the repositories still on disk, so the kept work can be opened again.
          const keptPaths = new Set(kept.map((k) => k.path))
          const remaining = record.repos.filter((r) => keptPaths.has(r.path))
          if (remaining.length === record.repos.length || remaining.length === 0) return
          record.repos = remaining
          record.repo_root = remaining[0].repo_root
          record.path = remaining[0].path
        }
        await writeJsonAtomic(wsFilePath, file)
      })
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    }

    try {
      const existing = (await this.#readClosesFile(profile)).closes[sessionId]
      const finished: CloseRecord = {
        session_id: sessionId,
        project_id: existing?.project_id ?? null,
        state: "done",
        started_at: existing?.started_at ?? this.#clock.now(),
        ended_at: this.#clock.now(),
        repos: existing?.repos ?? repos,
        removed: kept.length === 0 && error === null,
        kept,
        results,
        error,
      }
      await this.#writeCloseRecord(profile, finished)
    } catch (err) {
      console.error("[gots] could not record a finished close:", err)
    }
  }

  async startClose(profile: string, sessionId: string) {
    if (this.#isSessionBusy(profile, sessionId)) {
      throw new ProjectError(
        "Stop the running turn before closing this session.",
        409,
        "session_busy",
      )
    }
    const file = await this.#readClosesFile(profile)
    const existing = file.closes[sessionId]
    const wsFile = await readWorkspacesFile(this.home, profile)
    const workspace = wsFile.workspaces[sessionId]

    if (existing && existing.state === "closing") {
      this.#spawnClose(profile, sessionId, workspace?.repos ?? existing.repos)
      return publicClose(existing)
    }

    const now = this.#clock.now()
    if (!workspace) {
      const doneRow: CloseRecord = {
        session_id: sessionId,
        project_id: existing?.project_id ?? null,
        state: "done",
        started_at: now,
        ended_at: now,
        repos: existing?.repos ?? [],
        removed: true,
        kept: [],
        results: [],
        error: null,
      }
      await this.#writeCloseRecord(profile, doneRow)
      return publicClose(doneRow)
    }

    const closingRow: CloseRecord = {
      session_id: sessionId,
      project_id: workspace.project_id,
      state: "closing",
      started_at: now,
      ended_at: null,
      repos: [...workspace.repos],
      removed: false,
      kept: [],
      results: [],
      error: null,
    }
    await this.#writeCloseRecord(profile, closingRow)
    this.#spawnClose(profile, sessionId, closingRow.repos)
    return publicClose(closingRow)
  }

  async readClose(profile: string, sessionId: string) {
    const file = await this.#readClosesFile(profile)
    const row = file.closes[sessionId]
    if (!row) {
      return { object: "gots.closing", session_id: sessionId, state: "none" }
    }
    return publicClose(row)
  }

  async readCloses(profile: string, limit = 20) {
    const file = await this.#readClosesFile(profile)
    const rows = Object.values(file.closes)
      .filter((row) => row.state === "done")
      .sort((a, b) => (b.ended_at ?? 0) - (a.ended_at ?? 0))
      .slice(0, limit)
    return { object: "gots.closes", closes: rows.map(publicClose) }
  }

  async resumeCloses(profiles: string[]): Promise<void> {
    for (const profile of profiles) {
      const file = await this.#readClosesFile(profile)
      const wsFile = await readWorkspacesFile(this.home, profile)
      for (const row of Object.values(file.closes)) {
        if (row.state === "closing") {
          const repos = wsFile.workspaces[row.session_id]?.repos ?? row.repos
          this.#spawnClose(profile, row.session_id, repos)
        }
      }
    }
  }

  async waitForCloses(): Promise<void> {
    while (this.#runningCloses.size > 0) {
      await Promise.allSettled([...this.#runningCloses.values()])
    }
  }
}

export interface CloseKeptItem {
  name: string
  path: string
  reason: string
}

export interface CloseResultItem {
  name: string
  removed: boolean
  reason?: string
}

export interface CloseRecord {
  session_id: string
  project_id: string | null
  state: "closing" | "done" | "failed"
  started_at: number
  ended_at: number | null
  repos: WorkspaceRepoRecord[]
  removed: boolean
  kept: CloseKeptItem[]
  results: CloseResultItem[]
  error: string | null
}

interface ClosesFile {
  schema: number
  closes: Record<string, CloseRecord>
}

function publicClose(row: CloseRecord) {
  return {
    object: "gots.closing",
    session_id: row.session_id,
    state: row.state,
    started_at: row.started_at,
    ended_at: row.ended_at,
    repos: row.repos.map((r) => r.name),
    removed: row.removed,
    kept: row.kept,
    results: row.results,
    error: row.error,
  }
}
