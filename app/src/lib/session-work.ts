/**
 * Coding sessions as the Gots plugin answers them, and the Code board the app draws from them: a
 * session's workspace (its branch, its mode, a plan waiting), a close's report, the files a chat's
 * edits changed, and the four bands Code sorts every session into.
 *
 * Import-free but for `project-board.ts`, `tool-calls.ts`, `tools.ts` and `words.ts`, so
 * `scripts/test-session-work.mjs` runs it with `node --experimental-strip-types`.
 */
import { prFailed, prReady, type PullRequest } from "./project-board.ts"
import { patchStats, writeStats } from "./tool-calls.ts"
import { callOutcome } from "./tools.ts"
import { reasonText } from "./wait-text.ts"
import { jobWords } from "./words.ts"

export type SessionMode = "plan" | "accept_edits" | "auto"

/** A coding session's mode as the composer and its + menu hand it around. */
export interface ModeControl {
  value: SessionMode
  /** Asks the host for the mode; resolves true when it took. */
  onChange: (next: SessionMode) => Promise<boolean>
  /** True while a change is on its way. */
  saving: boolean
}

/** Auto until a session says otherwise. */
export const DEFAULT_MODE: SessionMode = "auto"

export const MODE_WORDS: Record<SessionMode, string> = {
  plan: "Plan",
  accept_edits: "Accept edits",
  auto: "Auto",
}

/** The line under the Mode switch: what the picked mode does. */
export const MODE_LINES: Record<SessionMode, string> = {
  plan: "Plans first, then waits for your OK.",
  accept_edits: "Makes changes, and asks before running commands.",
  auto: "Makes changes and runs commands without asking.",
}

/** What a stored mode reads as: an older build's `theseus` is Auto, a name nothing knows is Accept edits. */
export function modeOf(raw: unknown): SessionMode {
  if (raw === "theseus") return "auto"
  if (raw === "auto" || raw === "plan") return raw
  return raw == null ? DEFAULT_MODE : "accept_edits"
}

/**
 * What a host advertises before Code offers to start a session on it: its projects, and the
 * `sessions` routes each turn's workspace is made through. Both a Hermes plugin and the Gots CLI
 * advertise them; a host missing either draws no composer.
 */
export const CODE_START_FEATURES = ["projects", "sessions"] as const

export function startsCode(features: readonly string[] | undefined): boolean {
  return CODE_START_FEATURES.every((feature) => features?.includes(feature) ?? false)
}

/**
 * The project folder paths a coding session was started in, carried on every workspace call: the
 * set the first turn asks the host to make worktrees in. Undefined for a record with no list of
 * paths, which asks for every repository of the project.
 */
export function startReposOf(conversation: object): string[] | undefined {
  const list = (conversation as { startRepos?: unknown }).startRepos
  return Array.isArray(list) && list.every((one) => typeof one === "string")
    ? (list as string[])
    : undefined
}

/** The mode a tap on the pill moves on to. */
export function nextMode(mode: SessionMode): SessionMode {
  return mode === "plan" ? "accept_edits" : mode === "accept_edits" ? "auto" : "plan"
}

/** A project session's worktrees and mode, as the plugin keeps them. */
export interface SessionWorkspace {
  projectId: string
  branch: string
  /** One worktree per repository, primary first; `name` is `user/repo`. */
  repos: { name: string; branch: string }[]
  mode: SessionMode
  planPending: boolean
  /** The newest plan the plugin saved, as `plans/<file>.md` under the project's folder. */
  planFile: string | null
  /** Where the agent's worktrees are and, in Plan, the plan's shape: every turn's `instructions`. */
  instructions: string
  /** Why the session can't take another turn. */
  blocked: string | null
}

const obj = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const str = (value: unknown) => (typeof value === "string" ? value : "")

/**
 * A workspace answer, or nothing where the plugin has none for this session. A record that names
 * another session is that one's (a stale copy), and its plan would be approved here by mistake.
 */
export function workspaceIn(body: unknown, session: string): SessionWorkspace | null {
  const raw = obj(body)
  const record = obj(raw.workspace)
  if (typeof record.branch !== "string") return null
  if (typeof record.session_id === "string" && record.session_id && record.session_id !== session)
    return null
  const repos = Array.isArray(record.repos) ? record.repos.map(obj) : []
  return {
    projectId: str(record.project_id),
    branch: record.branch,
    repos: repos
      .filter((r) => typeof r.name === "string")
      .map((r) => ({ name: str(r.name), branch: str(r.branch) || str(record.branch) })),
    mode: modeOf(record.mode),
    planPending: Boolean(record.plan_pending),
    planFile: str(record.plan_file) || null,
    instructions: str(raw.instructions),
    blocked: str(raw.blocked) || null,
  }
}

/**
 * Sent with every turn of a project session, before the plugin's own line. `todo_list` is a deferred
 * tool, so without it the agent rarely keeps the list Steps reads. Fixed, so the prompt cache holds.
 */
export const PLAN_HINT =
  "When a task takes three or more steps, plan it first with the todo_list tool (load it through " +
  "tool search if it isn't loaded yet), keep exactly one item in progress, and update the list as " +
  "each step is done."

const PLAN_GO_AHEAD = "Go ahead with the plan"

/** What Start sends under a plan: work through the saved plan's checkpoints, or just a go-ahead. */
export function planApprovalMessage(planFile: string | null | undefined) {
  if (!planFile) return `${PLAN_GO_AHEAD}.`
  return (
    `${PLAN_GO_AHEAD} in \`${planFile}\`. Work through its checkpoints in order and commit ` +
    "each one on this branch with the commit message it names, then open the pull request."
  )
}

/** What a session's close ended with, as the plugin reports it. */
export interface SessionClose {
  /** Closing while the host works on it; done once it has, failed when it couldn't finish. */
  state: "closing" | "done" | "failed" | "none"
  /** Worktrees kept because they hold uncommitted or unpushed work. */
  kept: number
  error: string | null
}

/** A close as the host answers it. The host records a close that couldn't finish as done, with its error. */
export function closeIn(body: unknown): SessionClose {
  const raw = obj(body)
  const error = str(raw.error) || null
  const state =
    raw.state === "closing" || raw.state === "failed"
      ? raw.state
      : raw.state === "done"
        ? error
          ? "failed"
          : "done"
        : "none"
  return { state, kept: Array.isArray(raw.kept) ? raw.kept.length : 0, error }
}

/** A file a chat's edits changed, and the lines added and removed across them. */
export interface FileChange {
  path: string
  add: number
  rem: number
  /** The edit calls that changed it, oldest first, so its sheet can show each one's diff. */
  calls: CallLike[]
}

export interface CallLike {
  name: string
  arguments?: string
  result?: string
}

const argsOf = (call: CallLike) => {
  try {
    return obj(JSON.parse(call.arguments ?? ""))
  } catch {
    return {}
  }
}

/**
 * The files this chat's edits touched, most changed first: a `write_file`'s new lines and a
 * `patch`'s diff, summed per path. A write that failed changed nothing; a failed patch counts only the
 * diff its result holds. Only what the chat holds: the branch's whole diff is the host's.
 */
export function changesOf(
  turns: { parts: { kind: string; calls?: CallLike[] }[] }[],
): FileChange[] {
  const byPath = new Map<string, FileChange>()
  for (const turn of turns)
    for (const part of turn.parts) {
      if (part.kind !== "tools") continue
      for (const call of part.calls ?? []) {
        const args = argsOf(call)
        const path = str(args.path)
        if (!path) continue
        if (call.name !== "patch" && callOutcome(call.name, call.result).state !== "ok") continue
        const stats =
          call.name === "patch" ? patchStats(call.result ?? "") : writeStats(call.name, args)
        if (!stats) continue
        const held = byPath.get(path) ?? { path, add: 0, rem: 0, calls: [] }
        byPath.set(path, {
          path,
          add: held.add + stats.added,
          rem: held.rem + stats.removed,
          calls: [...held.calls, call],
        })
      }
    }
  return [...byPath.values()].sort((a, b) => b.add + b.rem - (a.add + a.rem))
}

/** The part of a path a row shows: its file name and the folder it sits in. */
export function shortPath(path: string) {
  const parts = path.split("/").filter(Boolean)
  return parts.slice(-2).join("/")
}

// The Code board

export type Band = "needs" | "working" | "ready" | "resting"

export type CodeWait =
  | { kind: "approval"; command?: string }
  | { kind: "question"; count: number }
  | { kind: "plan" }
  | { kind: "stalled"; reason: string }

/** One coding session as the board reads it. */
export interface CodeSession {
  /** The chat's id, which opens it. */
  id: string
  /** The Hermes session, which the host's reads are keyed by. */
  session: string
  title: string
  project: string
  branch?: string
  at: number
  resolvedAt?: number
  wait?: CodeWait
  running: boolean
  helpers: number
  /** Commands left running in the background, which count as work for the session. */
  jobs?: number
  prs: PullRequest[]
  /** A run that ended since the read point still waits to be opened. */
  unread?: boolean
  /** The bot's to-do list, where it was read: steps done, all of them and the one in progress. */
  steps?: { done: number; total: number; now?: string }
}

export interface CodeCard {
  id: string
  session: string
  title: string
  project: string
  /** The project and worktree (its branch), as the row's code-face line. */
  where: string
  /** When it last moved, for a working row's time. */
  at: number
  band: Band
  wait?: CodeWait
  /** A run that ended since the read point still waits to be opened. */
  unread?: boolean
  /** When the session was resolved, for the Done band's order and this-week count. */
  resolvedAt?: number
  pr?: PullRequest
  helpers: number
  jobs?: number
  steps?: CodeSession["steps"]
}

export interface CodeBoard {
  needs: CodeCard[]
  working: CodeCard[]
  ready: CodeCard[]
  resting: CodeCard[]
  /** Every session the reader resolved, newest resolved first. */
  resolved: CodeCard[]
}

/** How long a resting session stays in the Idle band before the board leaves it out. */
export const RESTING_MS = 7 * 86_400_000

/** How many done sessions the Code board's Done band shows first. */
export const DONE_FIRST = 5

/** How many done sessions the Code board adds each time the reader asks or scrolls. */
export const DONE_PAGE = 10

/**
 * Sorts sessions into the bands: waiting on you, working, a pull request whose checks passed,
 * resting, and done. A failed check waits on you, since the reader has to look at it. A resolved
 * session leaves the bands for the Done list, newest resolved first; one resting longer than a week
 * is left out.
 */
export function codeBoardOf(sessions: CodeSession[], now: number): CodeBoard {
  const board: CodeBoard = { needs: [], working: [], ready: [], resting: [], resolved: [] }
  const baseOf = (s: CodeSession) => ({
    id: s.id,
    session: s.session,
    title: s.title,
    project: s.project,
    where: codeLine(s.project, s.branch),
    at: s.at,
    helpers: s.helpers,
    ...(s.jobs ? { jobs: s.jobs } : {}),
    steps: s.steps,
    ...(s.unread ? { unread: true } : {}),
  })
  const done = sessions
    .filter((s): s is CodeSession & { resolvedAt: number } => s.resolvedAt !== undefined)
    .sort((a, b) => b.resolvedAt - a.resolvedAt || b.at - a.at)
  for (const s of done)
    board.resolved.push({
      ...baseOf(s),
      band: "resting",
      resolvedAt: s.resolvedAt,
    })
  const newest = [...sessions].sort((a, b) => b.at - a.at)
  for (const s of newest) {
    if (s.resolvedAt) continue
    const base = baseOf(s)
    const failed = s.prs.find(prFailed)
    const ready = s.prs.find(prReady)
    if (s.wait) board.needs.push({ ...base, band: "needs", wait: s.wait })
    else if (s.running || s.helpers > 0 || (s.jobs ?? 0) > 0)
      board.working.push({ ...base, band: "working" })
    else if (failed) board.needs.push({ ...base, band: "needs", pr: failed })
    else if (ready) board.ready.push({ ...base, band: "ready", pr: ready })
    else if (now - s.at < RESTING_MS) board.resting.push({ ...base, band: "resting" })
  }
  return board
}

/** Whether a session is at work now: its own run, its sub-agents, or its background jobs. */
export function atWork(
  runs: {
    running: { has(id: string): boolean }
    subagents: Record<string, number>
    jobs: Record<string, readonly unknown[]>
  },
  session: string,
): boolean {
  return (
    runs.running.has(session) ||
    (runs.subagents[session] ?? 0) > 0 ||
    (runs.jobs[session]?.length ?? 0) > 0
  )
}

/** A Code row's one line under its title: `<project> - <detail>`, or the project alone. */
export function codeLine(project: string, detail?: string): string {
  return detail ? `${project} - ${detail}` : project
}

/** What a working row says its session is on: its step, its background jobs, or only that it works. */
export function workingStep(card: Pick<CodeCard, "steps" | "jobs">): string {
  return card.steps?.now ?? (card.jobs ? jobWords(card.jobs) : "Working")
}

/** Whether a Needs you card is there for its failed checks, not a prompt that waits for an answer. */
export const needFailed = (card: CodeCard) => !card.wait

/** The Needs you card's first line: what the session wants. */
export function needWords(card: CodeCard): string {
  const wait = card.wait
  if (!wait) return card.pr ? `Checks failed on #${card.pr.number}` : "Needs you"
  return reasonText(wait)
}

/** The lead line's two counts: what needs you and how many sessions work. */
export function codeLead(board: CodeBoard) {
  return { needs: board.needs.length, working: board.working.length }
}

/** The pull request a session's pill shows: one to look at first, then a green one, then its newest. */
export function sessionPr(prs: PullRequest[]): PullRequest | undefined {
  const open = prs.filter((pr) => pr.state === "open" || pr.state === "draft")
  const newest = (list: PullRequest[]) => [...list].sort((a, b) => b.number - a.number)[0]
  return prs.find(prFailed) ?? prs.find(prReady) ?? newest(open) ?? newest(prs)
}

/** Whether a pull request is still live: open or a draft. */
export const prLive = (pr: PullRequest) => pr.state === "open" || pr.state === "draft"

/** Pull requests as the work list orders them: failed checks first, live newest first, then finished. */
export function prOrder(prs: PullRequest[]): PullRequest[] {
  const newest = (list: PullRequest[]) => [...list].sort((a, b) => b.number - a.number)
  const failed = newest(prs.filter(prFailed))
  const live = newest(prs.filter((pr) => prLive(pr) && !prFailed(pr)))
  const finished = newest(prs.filter((pr) => !prLive(pr)))
  return [...failed, ...live, ...finished]
}

/** The work list's pull request rows, with finished ones folded where live ones are beside them. */
export function prRows(prs: PullRequest[]): { rows: PullRequest[]; folded: PullRequest[] } {
  const ordered = prOrder(prs)
  const rows = ordered.filter(prLive)
  if (!rows.length) return { rows: ordered, folded: [] }
  return { rows, folded: ordered.filter((pr) => !prLive(pr)) }
}

/** The work list's pull request heading: singular for one, counting live ones. */
export function prHeading(prs: PullRequest[]): { name: string; note?: string } {
  const live = prs.filter(prLive).length
  return {
    name: prs.length === 1 ? "Pull request" : "Pull requests",
    ...(live ? { note: `${live} open` } : {}),
  }
}

/** Changed files ordered by file name alphabetically, the full path breaking a tie. */
export function changesByFile<T extends { path: string }>(changes: T[]): T[] {
  const name = (path: string) => path.split("/").filter(Boolean).pop() ?? path
  return [...changes].sort((a, b) => {
    const byName = name(a.path).localeCompare(name(b.path), undefined, { sensitivity: "base" })
    return byName !== 0 ? byName : a.path.localeCompare(b.path)
  })
}

/** The icon a changed file wears at the start of its row, from its extension. */
export type FileKind =
  | "code"
  | "json"
  | "text"
  | "image"
  | "video"
  | "audio"
  | "archive"
  | "sheet"
  | "config"
  | "file"

const FILE_KINDS: Record<string, FileKind> = {
  ts: "code",
  tsx: "code",
  js: "code",
  jsx: "code",
  mjs: "code",
  cjs: "code",
  py: "code",
  go: "code",
  rs: "code",
  rb: "code",
  java: "code",
  kt: "code",
  kts: "code",
  swift: "code",
  c: "code",
  h: "code",
  cpp: "code",
  hpp: "code",
  cs: "code",
  php: "code",
  vue: "code",
  svelte: "code",
  astro: "code",
  css: "code",
  scss: "code",
  sass: "code",
  less: "code",
  html: "code",
  htm: "code",
  sql: "code",
  sh: "code",
  bash: "code",
  zsh: "code",
  dart: "code",
  lua: "code",
  r: "code",
  ex: "code",
  exs: "code",
  json: "json",
  jsonc: "json",
  md: "text",
  mdx: "text",
  txt: "text",
  rst: "text",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  bmp: "image",
  ico: "image",
  avif: "image",
  heic: "image",
  mp4: "video",
  mov: "video",
  webm: "video",
  mkv: "video",
  avi: "video",
  m4v: "video",
  mp3: "audio",
  wav: "audio",
  ogg: "audio",
  m4a: "audio",
  flac: "audio",
  aac: "audio",
  zip: "archive",
  tar: "archive",
  gz: "archive",
  tgz: "archive",
  bz2: "archive",
  xz: "archive",
  "7z": "archive",
  rar: "archive",
  csv: "sheet",
  tsv: "sheet",
  xls: "sheet",
  xlsx: "sheet",
  numbers: "sheet",
  yml: "config",
  yaml: "config",
  toml: "config",
  ini: "config",
  conf: "config",
  cfg: "config",
  env: "config",
  properties: "config",
  lock: "config",
}

export function fileKindOf(path: string): FileKind {
  const name = path.split("/").filter(Boolean).pop() ?? path
  const dot = name.lastIndexOf(".")
  if (dot <= 0) return "file"
  return FILE_KINDS[name.slice(dot + 1).toLowerCase()] ?? "file"
}

/** What a pull request's pill and section say of it, and in which colour. */
export function prLine(pr: PullRequest): { words: string; tone: "green" | "danger" | "muted" } {
  if (pr.state === "merged") return { words: "merged", tone: "muted" }
  if (pr.state === "closed") return { words: "closed", tone: "muted" }
  if (pr.state === "draft") return { words: "draft", tone: "muted" }
  if (pr.checks === "failure") return { words: "checks failed", tone: "danger" }
  if (pr.checks === "pending") return { words: "checks running", tone: "muted" }
  return { words: "checks passed", tone: "green" }
}

/** A session's header ring and line: what the canvas's states table names. */
export interface SessionProgress {
  /** Done ÷ total, or null where there is no fraction to fill. */
  frac: number | null
  /** A quarter arc turning while the bot works with no to-dos yet. */
  spin: boolean
  line: string
  tone: "muted" | "info" | "green" | "danger"
  dot: "green" | "red" | null
}

export interface SessionProgressInput {
  /** A resolved session has no ring. */
  resolved?: boolean
  busy?: boolean
  /** The bot's to-do list; cancelled items are left out. */
  items?: readonly { content: string; status: string }[]
  /** Waiting on the reader: a plan, a question, an approval or a blocked session. */
  waiting?: boolean
  prs?: readonly PullRequest[]
  /** Changes, sub-agents or made files are there for the work to show. */
  work?: boolean
  /** Commands left running in the background. */
  jobs?: number
}

/**
 * The header pill's ring and line for a code session. The priority order is the hand-off's:
 * waiting for you, then checks failed, then working on steps, then the pull request, then all done.
 * Null when the session is resolved or has nothing to show.
 */
export function sessionProgress(input: SessionProgressInput): SessionProgress | null {
  const { resolved, busy, waiting } = input
  if (resolved) return null
  const items = (input.items ?? []).filter((item) => item.status !== "cancelled")
  const total = items.length
  const done = items.filter((item) => item.status === "completed").length
  const steps = total > 0
  const frac = steps ? done / total : null
  const now =
    items.find((item) => item.status === "in_progress")?.content ??
    items.find((item) => item.status !== "completed")?.content ??
    ""
  const pr = sessionPr([...(input.prs ?? [])])
  const failed = Boolean(pr && prFailed(pr))
  const shown = steps || busy || waiting || Boolean(pr) || Boolean(input.work)
  if (!shown) return null

  const prDot: SessionProgress["dot"] =
    pr && pr.state === "open" && pr.checks === "success"
      ? "green"
      : pr && pr.state === "open" && pr.checks === "failure"
        ? "red"
        : null
  const open = (input.prs ?? []).filter((one) => one.state === "open").length
  const extra = pr ? open - (pr.state === "open" ? 1 : 0) : 0
  const withExtra = (line: string) => (extra > 0 ? `${line} +${extra}` : line)

  if (waiting) {
    return { frac, spin: false, line: withExtra("Waiting for you"), tone: "info", dot: prDot }
  }
  if (pr && failed) {
    return {
      frac: steps && done < total ? done / total : 1,
      spin: false,
      line: withExtra(`#${pr.number} checks failed`),
      tone: "danger",
      dot: "red",
    }
  }
  if (input.jobs && !busy) {
    return {
      frac: steps && done < total ? done / total : null,
      spin: !steps,
      line: withExtra(jobWords(input.jobs)),
      tone: "muted",
      dot: prDot,
    }
  }
  if (steps && done < total && (busy || !pr)) {
    return {
      frac: done / total,
      spin: false,
      line: withExtra(`${done} of ${total} · ${now}`),
      tone: "muted",
      dot: prDot,
    }
  }
  if (pr) {
    const look = prLine(pr)
    const tone = look.tone === "danger" ? "danger" : look.words === "checks passed" ? "green" : "muted"
    return {
      frac: pr.state === "merged" ? 1 : steps && done < total ? done / total : 1,
      spin: false,
      line: withExtra(`#${pr.number} ${look.words}`),
      tone,
      dot: prDot,
    }
  }
  if (busy && !steps) {
    return { frac: null, spin: true, line: "Working", tone: "muted", dot: null }
  }
  if (steps) {
    return { frac: 1, spin: false, line: `All ${total} done`, tone: "muted", dot: null }
  }
  return { frac: null, spin: false, line: "All 0 done", tone: "muted", dot: null }
}

/** A sub-agent's state, as its chat card, work-list row and header read it. */
export type SubagentState = "starting" | "running" | "idle" | "done" | "failed"

/** The status word a sub-agent's state reads as: the four words every subtitle ends on. */
export const SUBAGENT_STATUS: Record<SubagentState, string> = {
  starting: "Running",
  running: "Running",
  idle: "Idle",
  done: "Done",
  failed: "Failed",
}

/** A sub-agent's state from the host's status: anything but running, stopped or failed is done. */
export function subagentState(status: unknown): SubagentState {
  return status === "running" || status === "starting"
    ? status
    : status === "stopped" || status === "idle"
      ? "idle"
      : status === "failed"
        ? "failed"
        : "done"
}

/** A sub-agent's subtitle: its provider/model route and status, or the status alone without one. */
export function subagentWords(state: SubagentState, model?: string | null): string {
  const route = (model ?? "").trim()
  const status = SUBAGENT_STATUS[state]
  return route ? `${route} - ${status}` : status
}

/** One sub-agent in the work list: what it was asked, where it stands, and the child it opens. */
export interface WorkListHelper {
  id: string
  goal: string
  state: SubagentState
  /** The child's model route, shown as provider/model in its subtitle. */
  model?: string
}
