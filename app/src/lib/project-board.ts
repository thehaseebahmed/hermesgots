/**
 * Projects as the host answers them, and the board the app draws from them: the projects on a bot's
 * server, a session's pull requests, the issues ready for the bot, the files its sessions filed and
 * what they cost, read defensively; then each project's four lanes and the pills its card shows.
 *
 * Imports only pure modules by their .ts names, so `scripts/test-project-board.mjs` runs it with
 * `node --experimental-strip-types`.
 */

import { daysBefore } from "./days.ts"
import { dateWords, timeWords } from "./format.ts"
import { sinceAgeWords } from "./since.ts"
import { jobWords } from "./words.ts"

export type ProjectStatus = "ready" | "cloning" | "failed"
export type FolderStatus = "queued" | "cloning" | "done" | "failed" | "removing"

export interface ProjectFolder {
  path: string
  label: string | null
  git: boolean
  repo: string | null
  branch: string | null
  status?: FolderStatus
  error?: string
}

export interface HostProject {
  id: string
  name: string
  description: string | null
  /** Epoch ms. */
  createdAt: number
  /** The newest session in one of its folders; unset when none has run there. */
  lastActiveAt?: number
  status: ProjectStatus
  /** Why a `failed` project failed. */
  error?: string
  archived: boolean
  /** When it was pinned; unset when it isn't. */
  pinnedAt?: number
  /** Primary folder first. */
  folders: ProjectFolder[]
  /** The agents (profiles) the host attaches it to; unset on a host that predates shared projects. */
  agents?: string[]
}

const FOLDER_STATUSES: FolderStatus[] = ["queued", "cloning", "done", "failed", "removing"]

const obj = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const str = (value: unknown) => (typeof value === "string" ? value : "")
const ms = (value: unknown) => (typeof value === "number" && value > 0 ? value * 1000 : undefined)

/** One project from the host, or nothing for a record this build can't read. */
export function projectIn(raw: unknown): HostProject | null {
  const p = obj(raw)
  if (typeof p.id !== "string" || typeof p.name !== "string") return null
  const folders = Array.isArray(p.folders) ? p.folders : []
  const project: HostProject = {
    id: p.id,
    name: p.name,
    description: str(p.description).trim() ? str(p.description) : null,
    createdAt: ms(p.created_at) ?? 0,
    lastActiveAt: ms(p.last_active),
    status: p.status === "cloning" || p.status === "failed" ? p.status : "ready",
    error: str(p.error) || undefined,
    archived: p.archived === true,
    pinnedAt: ms(p.pinned_at),
    folders: folders
      .map(obj)
      .filter((f) => typeof f.path === "string")
      .map((f) => ({
        path: f.path as string,
        label: str(f.label) || null,
        git: f.git === true,
        repo: str(f.repo) || null,
        branch: str(f.branch) || null,
        status: FOLDER_STATUSES.find((s) => s === f.status),
        error: str(f.error) || undefined,
      })),
  }
  if (Array.isArray(p.agents)) {
    project.agents = p.agents.filter((agent): agent is string => typeof agent === "string")
  }
  return project
}

/**
 * The host's list. An answer with no list is not an empty list: saying the server has no projects
 * would be a guess about a read that never happened.
 */
export function projectsIn(body: unknown): HostProject[] {
  const list = obj(body).projects
  if (!Array.isArray(list)) throw new Error("The host answered without its projects.")
  return list.map(projectIn).filter((p): p is HostProject => p !== null)
}

/** A folder's name as a chip names it: its repository, its label, or the last part of its path. */
function folderName(folder: ProjectFolder) {
  return (
    folder.repo ?? folder.label ?? folder.path.split(/[\\/]/).filter(Boolean).at(-1) ?? folder.path
  )
}

/** The project's repositories, or its folders where none is one, with the branch each starts from. */
export function reposOf(project: HostProject): [string, string][] {
  const live = project.folders.filter((f) => f.status !== "removing")
  const repos = live.filter((f) => f.git)
  return (repos.length ? repos : live).map((f) => [folderName(f), f.branch ?? ""])
}

/**
 * A project's repositories as a new coding session's list draws them: each git folder not being
 * removed, with the folder path the host names a worktree by.
 */
export function sessionRepos(project: HostProject): { name: string; path: string }[] {
  return project.folders
    .filter((f) => f.git && f.status !== "removing")
    .map((f) => ({ name: folderName(f), path: f.path }))
}

/** While a project clones: how far along, and the words the list says. */
export function cloningOf(project: HostProject): { part: number; words: string } | undefined {
  if (project.status !== "cloning") return undefined
  const repos = project.folders.filter((f) => f.repo)
  const total = Math.max(repos.length, 1)
  const done = repos.filter((f) => f.status === "done").length
  const at = Math.min(done + 1, total)
  return {
    part: Math.round((Math.max(done, 0.25) / total) * 100),
    words: `Cloning ${at} of ${total} ${total === 1 ? "repository" : "repositories"}`,
  }
}

/** Pinned first, newest pin first; then the most recently worked on, then the newest made. */
export function projectOrder(a: HostProject, b: HostProject) {
  if (a.pinnedAt || b.pinnedAt) return (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0)
  return (b.lastActiveAt ?? b.createdAt) - (a.lastActiveAt ?? a.createdAt)
}

/** The projects a session can start in: ready on the host and not archived, in the lists' order. */
export function startable(projects: HostProject[] | undefined): HostProject[] {
  return (projects ?? []).filter((p) => !p.archived && p.status === "ready").sort(projectOrder)
}

/** A project's letter Coin, the same on every device: its hue and shape from its id. */
export function coinOf(id: string): { hue: number; lobes: number; phase: number } {
  let hash = 2166136261
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
  const n = hash >>> 0
  return { hue: n % 360, lobes: 5 + ((n >>> 9) % 5), phase: ((n >>> 14) % 100) / 100 }
}

// Pull requests

export type PrState = "open" | "draft" | "merged" | "closed"
export type PrChecks = "success" | "failure" | "pending"

export interface PullRequest {
  repo: string
  number: number
  title: string
  state: PrState
  checks: PrChecks | null
  url: string | null
  /** Epoch ms when GitHub merged it, where the host reports it. */
  mergedAt?: number
}

const PR_STATES: PrState[] = ["open", "draft", "merged", "closed"]
const PR_CHECKS: PrChecks[] = ["success", "failure", "pending"]

export function prsIn(value: unknown): PullRequest[] {
  if (!Array.isArray(value)) return []
  return value.map(obj).flatMap((pr) => {
    const state = PR_STATES.find((s) => s === pr.state)
    if (typeof pr.number !== "number" || !state) return []
    return [
      {
        repo: str(pr.repo),
        number: pr.number,
        title: str(pr.title),
        state,
        checks: PR_CHECKS.find((c) => c === pr.checks) ?? null,
        url: str(pr.url) || null,
        mergedAt: ms(pr.merged_at),
      },
    ]
  })
}

/** Every named session's pull requests in one read (`GET prs?session=…`). */
export function prsBatchIn(body: unknown): Record<string, PullRequest[]> {
  const prs: Record<string, PullRequest[]> = {}
  for (const [id, list] of Object.entries(obj(obj(body).prs))) prs[id] = prsIn(list)
  return prs
}

/** An open pull request, never a draft, whose checks failed: one the reader has to look at. */
export const prFailed = (pr: PullRequest) => pr.state === "open" && pr.checks === "failure"
/** An open pull request, never a draft, whose checks settled green or that has none. */
export const prReady = (pr: PullRequest) =>
  pr.state === "open" && pr.checks !== "pending" && pr.checks !== "failure"

export type PrGroupKey = "failing" | "ready" | "draft" | "done"

/** A card's PRs in the sheet's order: checks failing, ready, draft, done. */
export const PR_GROUP_ORDER: readonly PrGroupKey[] = ["failing", "ready", "draft", "done"]

const PR_GROUP_LABELS: Record<PrGroupKey, string> = {
  failing: "Checks Failing",
  ready: "Ready",
  draft: "Draft",
  done: "Done",
}

/** Which PR group a pull request belongs to, for the sheet's headings. */
export function prGroupOf(pr: PullRequest): PrGroupKey {
  if (pr.state === "merged" || pr.state === "closed") return "done"
  if (pr.state === "open" && pr.checks === "failure") return "failing"
  if (pr.state === "draft" || pr.checks === "pending") return "draft"
  return "ready"
}

export interface PrGroup {
  key: PrGroupKey
  label: string
  prs: PullRequest[]
}

/** A card's PRs grouped by status in the sheet's order, leaving empty groups out. */
export function groupPrs(prs: PullRequest[]): PrGroup[] {
  return PR_GROUP_ORDER.map((key) => ({
    key,
    label: PR_GROUP_LABELS[key],
    prs: prs.filter((pr) => prGroupOf(pr) === key),
  })).filter((group) => group.prs.length > 0)
}

// Issues ready for the bot

/** A task count the host sent, when both numbers are whole and sane. */
function taskCounts(value: unknown): { done: number; total: number } | undefined {
  const raw = obj(value)
  const done = raw.done
  const total = raw.total
  if (
    typeof done !== "number" ||
    typeof total !== "number" ||
    !Number.isInteger(done) ||
    !Number.isInteger(total) ||
    done < 0 ||
    total < 0 ||
    done > total
  )
    return undefined
  return { done, total }
}

/** A GitHub timestamp (ISO 8601) as epoch ms, or undefined when it isn't one. */
function updatedAt(value: unknown): number | undefined {
  if (typeof value !== "string" || !value) return undefined
  const at = Date.parse(value)
  return Number.isFinite(at) && at > 0 ? at : undefined
}

/** A label colour map, keeping only string names and string colours. */
export function labelColorsOf(value: unknown): Record<string, string> | undefined {
  const raw = obj(value)
  const colors: Record<string, string> = {}
  for (const [name, color] of Object.entries(raw)) {
    if (typeof color === "string" && color.trim()) colors[name] = color
  }
  return Object.keys(colors).length ? colors : undefined
}

export interface ReadyIssue {
  repo: string
  number: number
  title: string
  url: string | null
  /** Labels GitHub shows on the issue. */
  labels?: string[]
  /** GitHub label colours by label name, as hex without or with the #. */
  labelColors?: Record<string, string>
  /** How many checklist tasks are ticked of the total. */
  tasks?: { done: number; total: number }
  /** Epoch ms when GitHub last changed the issue. */
  updatedAt?: number
  /** What's still open ahead of it, when it can't be started yet. */
  blockers: number[]
}

/**
 * A project's issues marked ready for the bot: the frontier, oldest first, then what an open one
 * still blocks. A 200 with no lists is no frontier: saying nothing is ready would be a guess.
 */
export function readyIssuesIn(body: unknown): { ready: ReadyIssue[]; blocked: ReadyIssue[] } {
  const raw = obj(body)
  if (!Array.isArray(raw.ready) && !Array.isArray(raw.blocked))
    throw new Error("The host answered without the project's issues.")
  const issues = (value: unknown) =>
    (Array.isArray(value) ? value : []).map(obj).flatMap((issue) =>
      typeof issue.number === "number"
        ? [
            {
              repo: str(issue.repo),
              number: issue.number,
              title: str(issue.title),
              url: str(issue.url) || null,
              ...(Array.isArray(issue.labels)
                ? {
                    labels: issue.labels.filter(
                      (label): label is string => typeof label === "string",
                    ),
                  }
                : {}),
              ...(labelColorsOf(issue.label_colors)
                ? { labelColors: labelColorsOf(issue.label_colors) }
                : {}),
              ...(taskCounts(issue.tasks) ? { tasks: taskCounts(issue.tasks) } : {}),
              ...(updatedAt(issue.updated_at) ? { updatedAt: updatedAt(issue.updated_at) } : {}),
              blockers: (Array.isArray(issue.blockers) ? issue.blockers : [])
                .map((b) => obj(b).number)
                .filter((n): n is number => typeof n === "number"),
            },
          ]
        : [],
    )
  return { ready: issues(raw.ready), blocked: issues(raw.blocked) }
}

// Library

export interface LibraryFile {
  name: string
  /** Its path on the host, which a signed URL is asked for. */
  path: string
  /** Epoch ms, when it was last written. */
  at: number
}

export interface LibraryFolder {
  name: string
  files: LibraryFile[]
}

export function libraryIn(body: unknown): LibraryFolder[] {
  const folders = obj(body).folders
  if (!Array.isArray(folders)) return []
  return folders
    .map(obj)
    .map((folder) => ({
      name: str(folder.name),
      files: (Array.isArray(folder.files) ? folder.files : [])
        .map(obj)
        .flatMap((file) =>
          typeof file.name === "string" &&
          typeof file.path === "string" &&
          typeof file.at === "number"
            ? [{ name: file.name, path: file.path, at: file.at }]
            : [],
        ),
    }))
    .filter((folder) => folder.name && folder.files.length)
}

/** The newest files across every folder, for Made lately. */
export function newestFiles(folders: LibraryFolder[], count: number): LibraryFile[] {
  return folders
    .flatMap((f) => f.files)
    .sort((a, b) => b.at - a.at)
    .slice(0, count)
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|heic)$/i
export const isImage = (name: string) => IMAGE.test(name)

// Usage

export interface ProjectUsage {
  sessions: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** Unset when Hermes priced none of its sessions. */
  cost?: number
  /** Each session's cost, costliest first, where Hermes priced it. */
  biggest: { id: string; title: string; cost: number }[]
}

const count = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0)

export function usageIn(body: unknown): ProjectUsage {
  const raw = obj(body)
  const threads = Array.isArray(raw.threads) ? raw.threads.map(obj) : []
  const biggest = threads
    .flatMap((t) => {
      const models = Array.isArray(t.models) ? t.models.map(obj) : []
      const priced = models.filter((m) => typeof m.cost_usd === "number")
      if (typeof t.id !== "string" || !priced.length) return []
      const cost = priced.reduce((n, m) => n + (m.cost_usd as number), 0)
      return [{ id: t.id, title: str(t.title) || "Untitled session", cost }]
    })
    .sort((a, b) => b.cost - a.cost)
  return {
    sessions: count(raw.sessions),
    input: count(raw.input_tokens),
    output: count(raw.output_tokens),
    cacheRead: count(raw.cache_read_tokens),
    cacheWrite: count(raw.cache_write_tokens),
    cost: typeof raw.cost_usd === "number" ? raw.cost_usd : undefined,
    biggest,
  }
}

/** Each kind's share of the tokens, whole percents that add up to 100 where there were any. */
export function usageShares(u: ProjectUsage): [string, number][] {
  const kinds: [string, number][] = [
    ["Input", u.input],
    ["Output", u.output],
    ["Cache write", u.cacheWrite],
    ["Cache read", u.cacheRead],
  ]
  const total = kinds.reduce((n, [, v]) => n + v, 0)
  if (!total) return kinds.map(([t]) => [t, 0])
  const shares = kinds.map(([t, v]) => [t, Math.round((v / total) * 100)] as [string, number])
  // Rounding can leave the bar a point short or over: the biggest kind takes up the difference.
  const off = 100 - shares.reduce((n, [, v]) => n + v, 0)
  const top = shares.reduce((best, s, i) => (s[1] > shares[best][1] ? i : best), 0)
  shares[top] = [shares[top][0], shares[top][1] + off]
  return shares
}

/** A token count as a card says it: 3.1M, 820K, 640. */
export function tokenWords(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`
  return String(n)
}

export const costWords = (usd: number) => `$${usd.toFixed(2)}`

// The board

/** Why a session waits on the reader, in the words a waiting row already says. */
export interface SessionWait {
  kind: "question" | "approval" | "plan" | "stalled"
  text: string
}

/** One of the bot's sessions in a project, as the board reads it. */
export interface BoardSession {
  /** The chat's id, which opens it. */
  id: string
  title: string
  /** The bot (profile id) whose chat this is, when it comes from a shared project's other agent. */
  bot?: string
  /** The GitHub issue this session was started from, when AFK started it. */
  issueNumber?: number
  /** Labels from the GitHub issue this session was started from. */
  labels?: string[]
  /** GitHub label colours by label name, from the issue this session was started from. */
  labelColors?: Record<string, string>
  /** The session's to-do list progress, when it has one. */
  tasks?: { done: number; total: number }
  /** Epoch ms of its last change. */
  at: number
  resolvedAt?: number
  wait?: SessionWait
  running: boolean
  helpers: number
  jobs?: number
  prs: PullRequest[]
}

/** A day as a card says it: after a verb ("on Monday", "today") and after "since" ("06:20", "Monday"). */
export interface Day {
  on: string
  since: string
}

/** A date in the card's foot format: "Nov 2024". */
export function monthYearOf(at: number): string {
  return dateWords(at, "en-US", { month: "short", year: "numeric" })
}

/** A moment's day, in the words a card puts it: today, yesterday, a weekday this week, else a date. */
export function dayWords(at: number, now: number): Day {
  const days = daysBefore(at, now)
  const date = new Date(at)
  if (days <= 0) {
    const time = timeWords(date, undefined, { hour: "2-digit", minute: "2-digit" })
    return { on: "today", since: time }
  }
  if (days === 1) return { on: "yesterday", since: "yesterday" }
  const name =
    days < 7
      ? dateWords(date, undefined, { weekday: "long" })
      : dateWords(date, undefined, { day: "numeric", month: "long" })
  return { on: `on ${name}`, since: name }
}

export type Lane = "needs" | "working" | "todo" | "done"
export type CardAct = "plan" | "open" | "failed" | "github" | "start"

export interface BoardCard {
  id: string
  title: string
  sub: string
  tone?: "info" | "green" | "muted"
  spin?: boolean
  faded?: boolean
  /** Finished work that sits in Done. */
  done?: boolean
  /** When it last moved, in the card's own foot words ("Updated Nov 2024"). */
  stamp?: string
  /** The GitHub issue number the card stands for. */
  issueNumber?: number
  /** Labels GitHub shows for the card's issue. */
  labels?: string[]
  /** GitHub label colours by label name. */
  labelColors?: Record<string, string>
  /** Checklist or to-do list progress, when the card has tasks. */
  tasks?: { done: number; total: number }
  /** The session's pull requests, for its PR menu. */
  prs?: PullRequest[]
  acts?: { id: CardAct; t: string }[]
  source?: { kind: "meeting" | "issue"; t: string; from: string }
  blocked?: boolean
  /** The session it opens, where it is one. */
  session?: string
  /** The bot (profile id) whose session this is, whose coin the card wears. */
  who?: string
  /** The pull request or issue its GitHub buttons open. */
  url?: string
  /** The session's last real change, even while the working lane sorts it at now. */
  changedAt?: number
  /** When it moved here, which orders a lane. */
  at: number
}

export type Board = Record<Lane, BoardCard[]>

/** How long finished work stays in Done. */
export const DONE_WINDOW_MS = 7 * 24 * 60 * 60_000

const WAIT_ACT: Record<SessionWait["kind"], { id: CardAct; t: string }> = {
  plan: { id: "plan", t: "Read the plan" },
  question: { id: "open", t: "Answer" },
  approval: { id: "open", t: "Review" },
  stalled: { id: "open", t: "Open" },
}

const byNewest = (a: BoardCard, b: BoardCard) => b.at - a.at

/**
 * One project's board. Each session sits in one lane: waiting on the reader or holding a pull
 * request to look at in Needs you; running in Working, and resting there faded; merged, closed or
 * resolved this week in Done. To do holds the issues marked ready for the bot.
 */
export function boardOf({
  sessions,
  issues,
  now,
  when,
  botName,
}: {
  sessions: BoardSession[]
  issues?: { ready: ReadyIssue[]; blocked: ReadyIssue[] }
  now: number
  /** A day as a card says it (`dayWords`). */
  when: (at: number) => Day
  botName: string
}): Board {
  const board: Board = { needs: [], working: [], todo: [], done: [] }
  const live = (s: BoardSession) =>
    s.prs.filter((pr) => pr.state === "open" || pr.state === "draft")
  for (const s of sessions) {
    const base = {
      id: s.id,
      title: s.title,
      session: s.id,
      changedAt: s.at,
      prs: s.prs,
      ...(s.bot ? { who: s.bot } : {}),
      ...(s.issueNumber ? { issueNumber: s.issueNumber } : {}),
      ...(s.labels?.length ? { labels: s.labels } : {}),
      ...(s.labelColors ? { labelColors: s.labelColors } : {}),
      ...(s.tasks ? { tasks: s.tasks } : {}),
    }
    const failed = s.prs.find(prFailed)
    const ready = s.prs.find(prReady)
    const finished = s.prs
      .filter((pr) => pr.state === "merged" || pr.state === "closed")
      .sort((a, b) => (b.mergedAt ?? 0) - (a.mergedAt ?? 0))[0]
    if (s.wait) {
      board.needs.push({
        ...base,
        sub: s.wait.text,
        tone: "info",
        acts: [WAIT_ACT[s.wait.kind]],
        stamp: `Updated ${monthYearOf(s.at)}`,
        at: s.at,
      })
    } else if (failed && !s.running) {
      board.needs.push({
        ...base,
        sub: `Checks failed on #${failed.number}`,
        tone: "info",
        acts: failed.url ? [{ id: "failed", t: "See what failed" }] : undefined,
        url: failed.url ?? undefined,
        stamp: `Updated ${monthYearOf(s.at)}`,
        at: s.at,
      })
    } else if (ready && !s.running) {
      board.needs.push({
        ...base,
        sub: `#${ready.number} checks passed`,
        tone: "info",
        acts: ready.url ? [{ id: "github" as const, t: "Open on GitHub" }] : [],
        url: ready.url ?? undefined,
        stamp: `Updated ${monthYearOf(s.at)}`,
        at: s.at,
      })
    } else if (s.running || (s.jobs ?? 0) > 0) {
      board.working.push({
        ...base,
        sub:
          s.helpers > 0
            ? `Working · ${s.helpers} ${s.helpers === 1 ? "sub-agent" : "sub-agents"}`
            : (s.jobs ?? 0) > 0
              ? `Working · ${jobWords(s.jobs ?? 0)}`
              : "Working",
        tone: "green",
        spin: true,
        stamp: `Updated ${monthYearOf(s.at)}`,
        at: now,
      })
    } else if (s.resolvedAt || (finished && !live(s).length)) {
      const at = finished?.mergedAt ?? s.resolvedAt ?? s.at
      if (now - at > DONE_WINDOW_MS) continue
      board.done.push({
        ...base,
        sub: finished
          ? `${finished.state === "merged" ? "Merged" : "Closed"} #${finished.number} ${when(at).on}`
          : `Finished ${when(at).on}`,
        faded: true,
        done: true,
        stamp: `Updated ${monthYearOf(at)}`,
        at,
      })
    } else {
      board.working.push({
        ...base,
        sub: `Resting since ${when(s.at).since}`,
        faded: true,
        stamp: `Updated ${monthYearOf(s.at)}`,
        at: s.at,
      })
    }
  }
  for (const issue of issues?.ready ?? []) {
    board.todo.push({
      id: `issue:${issue.repo}#${issue.number}`,
      title: issue.title || `#${issue.number}`,
      sub: `Ready for ${botName}`,
      source: { kind: "issue", t: `#${issue.number} on GitHub`, from: `#${issue.number}` },
      url: issue.url ?? undefined,
      issueNumber: issue.number,
      ...(issue.labels?.length ? { labels: issue.labels } : {}),
      ...(issue.labelColors ? { labelColors: issue.labelColors } : {}),
      ...(issue.tasks ? { tasks: issue.tasks } : {}),
      ...(issue.updatedAt ? { stamp: `Updated ${monthYearOf(issue.updatedAt)}` } : {}),
      at: 0,
    })
  }
  for (const issue of issues?.blocked ?? []) {
    board.todo.push({
      id: `issue:${issue.repo}#${issue.number}`,
      title: issue.title || `#${issue.number}`,
      sub: issue.blockers.length
        ? `Waits on ${issue.blockers.map((n) => `#${n}`).join(", ")}`
        : "Waits on another issue",
      source: { kind: "issue", t: `#${issue.number} on GitHub`, from: `#${issue.number}` },
      url: issue.url ?? undefined,
      issueNumber: issue.number,
      ...(issue.labels?.length ? { labels: issue.labels } : {}),
      ...(issue.labelColors ? { labelColors: issue.labelColors } : {}),
      ...(issue.tasks ? { tasks: issue.tasks } : {}),
      ...(issue.updatedAt ? { stamp: `Updated ${monthYearOf(issue.updatedAt)}` } : {}),
      blocked: true,
      at: 0,
    })
  }
  board.needs.sort(byNewest)
  // Running first, then resting, each newest first.
  board.working.sort((a, b) => Number(!!a.faded) - Number(!!b.faded) || b.at - a.at)
  board.done.sort(byNewest)
  return board
}

export type Flow = "needs" | "working" | "todo" | "rest"

/** The pills a project's card shows: what needs you, what's running, what's left and what rests. */
export function flowOfBoard(board: Board): [Flow, number][] {
  const working = board.working.filter((c) => !c.faded).length
  const resting = board.working.length - working
  const todo = board.todo.filter((c) => !c.blocked).length
  const flow: [Flow, number][] = [
    ["needs", board.needs.length],
    ["working", working],
    ["todo", todo],
  ]
  const shown = flow.filter(([, n]) => n > 0)
  // Resting work is only worth a pill when nothing else is going on.
  return shown.length ? shown : resting ? [["rest", resting]] : []
}

/** The gallery never ellipsizes the age of an activity; it is a separate, compact segment. */
export interface ProjectActivityTime {
  short: string
  full: string
  at?: number
}

function projectTime(at: number | undefined, now: number): ProjectActivityTime | undefined {
  if (!at || at < 0 || !Number.isFinite(new Date(at).getTime())) return
  return { ...sinceAgeWords(at, now), at }
}

/** A project card's last line: newest news and its real age, or when it was last worked on. */
export function lastLineOf(
  project: HostProject,
  board: Board | undefined,
  now: number,
): { last: string; lastTime?: ProjectActivityTime } {
  if (project.status === "failed") return { last: project.error || "Couldn’t make it" }
  if (project.archived) return { last: "Archived" }
  const news = board?.needs[0] ?? board?.working.find((c) => !c.faded)
  if (news)
    return {
      last: `Latest: ${news.title} · ${news.sub.charAt(0).toLowerCase()}${news.sub.slice(1)}`,
      lastTime: projectTime(news.changedAt, now),
    }
  if (project.status !== "cloning" && project.lastActiveAt)
    return { last: "Last worked", lastTime: projectTime(project.lastActiveAt, now) }
  return project.createdAt
    ? { last: "Made", lastTime: projectTime(project.createdAt, now) }
    : { last: "" }
}
