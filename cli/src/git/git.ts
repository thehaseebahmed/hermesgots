import { randomBytes, randomInt } from "node:crypto"
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { appendFile, mkdir, readFile } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)
const GIT_TIMEOUT_MS = 30_000

/** Strips inherited `GIT_*` hook variables so calls act only on the explicit repo `cwd`. */
export function sanitizedGitEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(baseEnv)) {
    if (!key.startsWith("GIT_")) out[key] = value
  }
  return out
}

export async function runGit(
  cwd: string,
  args: string[],
  options: { timeoutMs?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    env: { ...sanitizedGitEnv(), ...options.env },
    timeout: options.timeoutMs ?? GIT_TIMEOUT_MS,
  })
  return stdout.trim()
}

/** git's own complaint, without the command line execFile puts in front of it. */
export function gitErrorMessage(err: unknown): string {
  const stderr = (err as { stderr?: unknown })?.stderr
  const text = typeof stderr === "string" && stderr.trim() ? stderr : ""
  const line = text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0)
  if (line) return line.replace(/^(fatal|error):\s*/i, "")
  if ((err as { killed?: boolean })?.killed) return "git took too long to answer."
  return "git could not complete the request."
}

// Matches the plugin's lists so a worktree branch reads the same in either host.
const ADJECTIVES = [
  "breezy",
  "cosmic",
  "dapper",
  "fuzzy",
  "gleaming",
  "jazzy",
  "lucky",
  "mellow",
  "nimble",
  "peppy",
  "quirky",
  "snazzy",
  "spry",
  "sunny",
  "swift",
  "wobbly",
  "zesty",
  "plucky",
]
const NOUNS = [
  "badger",
  "biscuit",
  "comet",
  "dumpling",
  "falcon",
  "hopper",
  "lantern",
  "marmot",
  "noodle",
  "otter",
  "pickle",
  "puffin",
  "quokka",
  "sprocket",
  "thimble",
  "walrus",
  "waffle",
  "yeti",
]

/** A short random worktree name: `<adjective>-<noun>-<hex4>`, like the plugin's `slug()`. */
export function randomBranchSlug(): string {
  const adjective = ADJECTIVES[randomInt(ADJECTIVES.length)]
  const noun = NOUNS[randomInt(NOUNS.length)]
  return `${adjective}-${noun}-${randomBytes(2).toString("hex")}`
}

export function slugify(input: string, fallback = "session"): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "")
  return slug || fallback
}

export function isGitRepo(folderPath: string): boolean {
  // A linked worktree uses a `.git` file rather than a directory.
  return existsSync(path.join(folderPath, ".git"))
}

export async function detectBaseBranch(repoRoot: string): Promise<string | null> {
  try {
    const ref = await runGit(repoRoot, [
      "symbolic-ref",
      "--short",
      "-q",
      "refs/remotes/origin/HEAD",
    ])
    if (ref) return ref.startsWith("origin/") ? ref.slice("origin/".length) : ref
  } catch {
    // Fall back to checked-out branch.
  }
  try {
    const branch = await runGit(repoRoot, ["branch", "--show-current"])
    if (branch) return branch
  } catch {
    // Detached HEAD or unreadable repo.
  }
  return null
}

const GITHUB_REMOTE_RE =
  /^(?:https?:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/

export async function detectOriginRepo(repoRoot: string): Promise<string | null> {
  try {
    const url = await runGit(repoRoot, ["remote", "get-url", "origin"])
    const match = GITHUB_REMOTE_RE.exec(url)
    return match ? match[1] : null
  } catch {
    return null
  }
}

export async function branchExists(repoRoot: string, branch: string): Promise<boolean> {
  try {
    await runGit(repoRoot, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])
    return true
  } catch {
    return false
  }
}

export async function pickUniqueBranch(
  repoRoots: string[],
  baseSlug: string,
): Promise<{ branch: string; slug: string }> {
  const clean = slugify(baseSlug, "session")
  for (let i = 1; i < 1000; i++) {
    const slug = i === 1 ? clean : `${clean}-${i}`
    const branch = `gots/${slug}`
    let taken = false
    for (const root of repoRoots) {
      if (await branchExists(root, branch)) {
        taken = true
        break
      }
    }
    if (!taken) return { branch, slug }
  }
  throw new Error(`Could not find a free branch name for '${clean}'.`)
}

const FETCH_TIMEOUT_MS = 15_000

/**
 * Where a new session branch starts: the remote's latest `origin/<base>` after a best-effort
 * fetch, or the local branch when offline or without a remote. `sha` is the commit it names.
 */
export async function resolveStartPoint(
  repoRoot: string,
  baseBranch: string | null,
): Promise<{ ref: string; sha: string }> {
  let ref = baseBranch ?? "HEAD"
  if (baseBranch) {
    try {
      await runGit(repoRoot, ["fetch", "--quiet", "--no-tags", "origin", baseBranch], {
        timeoutMs: FETCH_TIMEOUT_MS,
        env: { GIT_TERMINAL_PROMPT: "0" },
      })
    } catch {
      // Offline, no origin, or no access: the local copy is the best there is.
    }
    if (await refExists(repoRoot, `refs/remotes/origin/${baseBranch}`)) {
      ref = `origin/${baseBranch}`
    }
  }
  const sha = await runGit(repoRoot, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])
  return { ref, sha }
}

export async function createWorktree(
  repoRoot: string,
  targetPath: string,
  branch: string,
  startPoint?: string | null,
): Promise<void> {
  // --no-track: a session branch is compared with its base when closing, not with an upstream.
  const args = ["worktree", "add", "--no-track", "-b", branch, targetPath]
  if (startPoint) {
    args.push(startPoint)
  }
  await runGit(repoRoot, args)
}

/** Deletes a branch only while it still points at `sha`, so work added since is never lost. */
export async function deleteBranchIfAt(
  repoRoot: string,
  branch: string,
  sha: string,
): Promise<void> {
  await runGit(repoRoot, ["update-ref", "-d", `refs/heads/${branch}`, sha])
}

/** `git branch -d`: git refuses when the branch holds commits not merged anywhere it knows. */
export async function deleteMergedBranch(repoRoot: string, branch: string): Promise<void> {
  await runGit(repoRoot, ["branch", "-d", branch])
}

/** Keeps `entry` out of `git status` for this repository and its worktrees. */
export async function excludeFromGit(worktreePath: string, entry: string): Promise<void> {
  const excludePath = path.resolve(
    worktreePath,
    await runGit(worktreePath, ["rev-parse", "--git-common-dir"]),
    "info",
    "exclude",
  )
  const current = await readFile(excludePath, "utf8").catch(() => "")
  if (current.split("\n").includes(entry)) return
  await mkdir(path.dirname(excludePath), { recursive: true })
  await appendFile(
    excludePath,
    `${current && !current.endsWith("\n") ? "\n" : ""}${entry}\n`,
    "utf8",
  )
}

async function refExists(repoRoot: string, ref: string): Promise<boolean> {
  try {
    await runGit(repoRoot, ["show-ref", "--verify", "--quiet", ref])
    return true
  } catch {
    return false
  }
}

export async function checkWorktreeClean(
  worktreePath: string,
  baseBranch?: string | null,
): Promise<{ clean: boolean; reason?: string }> {
  const status = await runGit(worktreePath, ["status", "--porcelain", "--ignored"])
  const lines = status.split("\n").filter((line) => line.length > 0)
  if (lines.some((line) => !line.startsWith("!! "))) {
    return { clean: false, reason: "Uncommitted changes in worktree." }
  }
  // A wholly ignored folder (dependencies, build output) can be made again; an ignored file such
  // as `.env` may be the only copy, so it keeps the worktree.
  const ignoredFiles = lines.map((line) => line.slice(3)).filter((entry) => !entry.endsWith("/"))
  if (ignoredFiles.length > 0) {
    return {
      clean: false,
      reason: `Ignored files would be deleted: ${ignoredFiles.slice(0, 3).join(", ")}${ignoredFiles.length > 3 ? "…" : ""}.`,
    }
  }
  try {
    const ahead = Number(await runGit(worktreePath, ["rev-list", "--count", "@{u}..HEAD"]))
    if (!Number.isFinite(ahead) || ahead > 0) {
      return { clean: false, reason: "Unpushed commits in worktree." }
    }
    return { clean: true }
  } catch {
    // No upstream configured on the session branch; fall back to origin/<base> or <base>.
  }
  if (baseBranch) {
    const remoteRef = `refs/remotes/origin/${baseBranch}`
    const localRef = `refs/heads/${baseBranch}`
    const compareRef = (await refExists(worktreePath, remoteRef))
      ? `origin/${baseBranch}`
      : (await refExists(worktreePath, localRef))
        ? baseBranch
        : null
    if (compareRef) {
      try {
        const ahead = Number(
          await runGit(worktreePath, ["rev-list", "--count", `${compareRef}..HEAD`]),
        )
        if (!Number.isFinite(ahead) || ahead > 0) {
          return { clean: false, reason: "Unpushed commits in worktree." }
        }
        return { clean: true }
      } catch {
        return { clean: false, reason: "Unable to verify commits are pushed." }
      }
    }
  }
  return { clean: false, reason: "Unable to verify commits are pushed." }
}

/** Removes a git worktree without `--force`, so git itself also refuses dirty trees. */
export async function removeWorktree(repoRoot: string, worktreePath: string): Promise<void> {
  await runGit(repoRoot, ["worktree", "remove", worktreePath])
}
