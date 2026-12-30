import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { CLI_VERSION } from "../model/types.ts"
import { LAUNCHD_LABEL, SYSTEMD_UNIT_NAME } from "../service/manager.ts"
import { sanitizedGitEnv } from "../git/git.ts"
import { installKind, readBuildInfo, versionLabel } from "../version/version.ts"

export { installKind }

export const PACKAGE_NAME = "@hermesgots/cli"
export const GITHUB_SOURCE = "github:thehaseebahmed/hermesgots"
const GITHUB_URL = "https://github.com/thehaseebahmed/hermesgots.git"

export type UpdateExec = (
  command: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>

export interface UpdateOptions {
  /** The running CLI's own entry file, to tell an npm install from a checkout. */
  entryPath: string
  /** Where to update from; by default npm once the package is published there, else GitHub. */
  from?: "npm" | "github"
  /** A branch, tag or commit on GitHub, for `from: "github"`. */
  ref?: string
  /** Install even when npm's latest is the version already running. */
  force?: boolean
  platform?: NodeJS.Platform
  userHome?: string
  uid?: number
  exec?: UpdateExec
  /** Prints a step as it starts. */
  log?: (line: string) => void
}

export interface UpdateResult {
  ok: boolean
  message: string
}

const execFileAsync = promisify(execFile)
const defaultExec: UpdateExec = async (command, args) => {
  const { stdout, stderr } = await execFileAsync(command, args, {
    // git takes no inherited GIT_* variables (cli/AGENTS.md, "Safe git").
    ...(command === "git" ? { env: sanitizedGitEnv() } : {}),
    timeout: 10 * 60_000,
    maxBuffer: 16 * 1024 * 1024,
  })
  return { stdout, stderr }
}

function failureText(err: unknown): string {
  const stderr = (err as { stderr?: unknown })?.stderr
  const line =
    typeof stderr === "string"
      ? stderr
          .split("\n")
          .map((l) => l.replace(/^npm (error|ERR!)\s*/, "").trim())
          .find((l) => l.length > 0 && !/^code\s/.test(l))
      : undefined
  return line || (err instanceof Error ? err.message : String(err))
}

async function publishedVersion(exec: UpdateExec): Promise<string | null> {
  try {
    const { stdout } = await exec("npm", ["view", PACKAGE_NAME, "version"])
    const version = stdout.trim()
    return version || null
  } catch {
    // Not published yet (E404), or the registry can't be reached.
    return null
  }
}

/**
 * The packed file's name from `npm pack --json`. npm 11 prints an array and npm 12 an object keyed
 * by package name, and a git source's prepare script prints into the same stream first, so the
 * JSON is the last value on stdout rather than all of it.
 */
export function packedFilename(stdout: string): string | null {
  const lines = stdout.split("\n")
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*[[{]/.test(lines[i])) continue
    let packed: unknown
    try {
      packed = JSON.parse(lines.slice(i).join("\n"))
    } catch {
      continue
    }
    const last = Array.isArray(packed)
      ? packed.at(-1)
      : packed && typeof packed === "object"
        ? Object.values(packed).at(-1)
        : undefined
    const name = (last as { filename?: unknown } | undefined)?.filename
    return typeof name === "string" && name ? name : null
  }
  return null
}

/**
 * The global install's version and the folders it lives in, as npm reports them. The version is
 * the one its build recorded in `dist/build-info.json`; the package's manifest is only the fallback
 * for an npm copy whose build wrote none, since a GitHub copy's root manifest isn't the CLI's.
 */
async function globalInstall(
  exec: UpdateExec,
): Promise<{ version: string | null; dir: string | null; cliDir: string | null }> {
  try {
    const root = (await exec("npm", ["root", "-g"])).stdout.trim()
    const dir = path.join(root, PACKAGE_NAME)
    // A copy packed from GitHub is the repository's root package with the CLI's build under cli/
    // and no cli/package.json; the npm package is the CLI itself.
    const nested = path.join(dir, "cli")
    const cliDir = existsSync(path.join(nested, "dist", "main.js")) ? nested : dir
    const built = readBuildInfo(path.join(cliDir, "dist")).version
    if (built) return { version: built, dir, cliDir }
    if (cliDir !== dir) return { version: null, dir, cliDir }
    const raw = await readFile(path.join(dir, "package.json"), "utf8")
    const version = (JSON.parse(raw) as { version?: unknown }).version
    return { version: typeof version === "string" ? version : null, dir, cliDir }
  } catch {
    return { version: null, dir: null, cliDir: null }
  }
}

/**
 * The commit a GitHub ref names now, so the pack builds exactly that commit and the install can
 * record it: npm fetches a GitHub source as a tarball, so its build has no git to ask.
 */
export async function resolveGitHubRef(
  exec: UpdateExec,
  ref: string | undefined,
): Promise<string | null> {
  if (ref && /^[0-9a-f]{40}$/i.test(ref)) return ref.toLowerCase()
  try {
    const { stdout } = await exec("git", ["ls-remote", GITHUB_URL, ref ?? "HEAD"])
    const refs = new Map<string, string>()
    for (const line of stdout.split("\n")) {
      const [sha, name] = line.trim().split(/\s+/)
      if (sha && name && /^[0-9a-f]{40}$/i.test(sha)) refs.set(name, sha.toLowerCase())
    }
    const names = ref
      ? [`refs/heads/${ref}`, `refs/tags/${ref}^{}`, `refs/tags/${ref}`, ref]
      : ["HEAD"]
    for (const name of names) {
      const sha = refs.get(name)
      if (sha) return sha
    }
    return null
  } catch {
    return null
  }
}

/** Records the commit in the installed copy's build info where its own build couldn't. */
async function recordCommit(cliDir: string, sha: string): Promise<void> {
  const file = path.join(cliDir, "dist", "build-info.json")
  const info = readBuildInfo(path.join(cliDir, "dist"))
  if (info.commit) return
  await writeFile(file, `${JSON.stringify({ ...info, commit: sha.slice(0, 7) })}\n`)
}

function unquoteSystemd(token: string): string {
  return token.replace(/%%/g, "%").replace(/\$\$/g, "$")
}

/** The entry file a service definition runs: the argument after node, as `gots service install` writes it. */
export function serviceEntryPath(definition: string, platform: NodeJS.Platform): string | null {
  if (platform === "linux") {
    const line = definition.split("\n").find((l) => l.startsWith("ExecStart="))
    if (!line) return null
    const tokens: string[] = []
    const rest = line.slice("ExecStart=".length)
    const pattern = /"((?:[^"\\]|\\.)*)"|(\S+)/g
    for (const match of rest.matchAll(pattern)) {
      tokens.push(match[1] !== undefined ? match[1].replace(/\\(.)/g, "$1") : (match[2] as string))
      if (tokens.length === 2) break
    }
    return tokens[1] ? unquoteSystemd(tokens[1]) : null
  }
  if (platform === "darwin") {
    const block = /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(definition)
    if (!block) return null
    const strings = [...block[1].matchAll(/<string>([\s\S]*?)<\/string>/g)].map((m) => m[1])
    const entry = strings[1]
    if (!entry) return null
    return entry
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&")
  }
  return null
}

/** Restarts an installed background service so it runs the new copy; says what it did. */
async function restartService(
  exec: UpdateExec,
  platform: NodeJS.Platform,
  userHome: string,
  uid: number | undefined,
  installDir: string | null,
): Promise<string | null> {
  const definition =
    platform === "linux"
      ? path.join(userHome, ".config", "systemd", "user", SYSTEMD_UNIT_NAME)
      : platform === "darwin"
        ? path.join(userHome, "Library", "LaunchAgents", `${LAUNCHD_LABEL}.plist`)
        : null
  if (!definition || !existsSync(definition)) return null
  // A service installed from npx's cache or a checkout would restart on its old copy, and one
  // installed before a switch between GitHub and npm names an entry file the install replaced
  // (`cli/dist/main.js` against `dist/main.js`), so it would restart onto nothing.
  const entry = serviceEntryPath(await readFile(definition, "utf8"), platform)
  if (!entry || !installDir || !entry.startsWith(installDir + path.sep)) {
    return "The background service runs another copy of gots; run 'gots service install' to move it onto this one."
  }
  if (!existsSync(entry)) {
    return "The update moved gots' entry file, so the background service can't start it; run 'gots service install'."
  }
  if (platform === "linux") {
    await exec("systemctl", ["--user", "restart", SYSTEMD_UNIT_NAME])
    return `Restarted ${SYSTEMD_UNIT_NAME}.`
  }
  if (platform === "darwin") {
    if (uid === undefined) return null
    try {
      await exec("launchctl", ["kickstart", "-k", `gui/${uid}/${LAUNCHD_LABEL}`])
      return `Restarted ${LAUNCHD_LABEL}.`
    } catch {
      // Not loaded, as after `gots service stop`: leave it stopped.
      return `${LAUNCHD_LABEL} is stopped; it runs the new version once you start it.`
    }
  }
  return null
}

/**
 * Installs the latest gots globally: from npm once `@hermesgots/cli` is published there, until
 * then from GitHub, by packing the repository and installing the package file, since a git URL
 * can't be installed with `-g` directly. Then restarts the background service if one is installed.
 */
export async function runUpdate(options: UpdateOptions): Promise<UpdateResult> {
  const exec = options.exec ?? defaultExec
  const log = options.log ?? (() => {})
  const platform = options.platform ?? process.platform
  const userHome = options.userHome ?? os.homedir()
  const uid = "uid" in options ? options.uid : process.getuid?.()

  const kind = installKind(options.entryPath)
  if (kind === "app") {
    return {
      ok: false,
      message:
        "This gots comes with the Gots Mac app, which puts the new one in place when the app updates.",
    }
  }
  if (kind === "checkout") {
    const root = path.resolve(path.dirname(options.entryPath), "..", "..")
    return {
      ok: false,
      message:
        `This gots runs from a checkout at ${root}, so updating it is a git pull there:\n` +
        "  git pull && cd cli && pnpm install && pnpm build",
    }
  }

  let from = options.from
  let latest: string | null = null
  if (from !== "github") {
    latest = await publishedVersion(exec)
    if (!latest && from === "npm") {
      return { ok: false, message: `${PACKAGE_NAME} isn't on npm yet; try --from github.` }
    }
    from = latest ? "npm" : "github"
  }
  if (from === "npm" && options.ref) {
    return { ok: false, message: "--ref picks a GitHub branch or tag; use it with --from github." }
  }

  if (from === "npm" && latest === CLI_VERSION && kind === "global" && !options.force) {
    return { ok: true, message: `gots ${CLI_VERSION} is the latest version.` }
  }

  const source = `${GITHUB_SOURCE}${options.ref ? `#${options.ref}` : ""}`
  let commit: string | null = null
  if (from === "npm") {
    log(`Installing ${PACKAGE_NAME}@${latest} from npm…`)
    try {
      await exec("npm", ["install", "-g", `${PACKAGE_NAME}@${latest}`])
    } catch (err) {
      return { ok: false, message: `npm couldn't install it: ${failureText(err)}` }
    }
  } else {
    commit = await resolveGitHubRef(exec, options.ref)
    const dir = await mkdtemp(path.join(os.tmpdir(), "gots-update-"))
    try {
      log(`Building gots from ${source}…`)
      let file: string
      try {
        // npm 12 refuses a git source without --allow-git, and `root` doesn't cover a pack target;
        // npm 11 accepts the flag too.
        const { stdout } = await exec("npm", [
          "pack",
          "--allow-git=all",
          commit ? `${GITHUB_SOURCE}#${commit}` : source,
          "--pack-destination",
          dir,
          "--json",
        ])
        const name = packedFilename(stdout)
        if (!name) throw new Error("npm pack named no file.")
        file = path.join(dir, path.basename(name))
      } catch (err) {
        return { ok: false, message: `Couldn't build gots from GitHub: ${failureText(err)}` }
      }
      log("Installing it…")
      try {
        // The package file carries its build, so its prepare script has nothing to do; npm 12
        // would otherwise warn that it blocked it.
        await exec("npm", ["install", "-g", "--ignore-scripts", file])
      } catch (err) {
        return { ok: false, message: `npm couldn't install it: ${failureText(err)}` }
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  const installed = await globalInstall(exec)
  if (commit && installed.cliDir) {
    try {
      await recordCommit(installed.cliDir, commit)
    } catch {
      // The install stands; --version says dev in place of the commit.
    }
  }
  const version =
    installed.version && installed.cliDir
      ? // Named with its commit, as `gots --version` and the app's About line name theirs.
        versionLabel(installed.version, readBuildInfo(path.join(installed.cliDir, "dist")))
      : (latest ?? "the latest version")
  const lines = [
    `Updated gots to ${version} from ${from === "npm" ? "npm" : source.replace("github:", "GitHub ")}.`,
  ]
  if (kind === "npx") {
    lines.push("You ran this through npx; the `gots` command now runs the installed copy.")
  }
  try {
    const restarted = await restartService(exec, platform, userHome, uid, installed.dir)
    if (restarted) lines.push(restarted)
  } catch (err) {
    lines.push(`Couldn't restart the service (${failureText(err)}); run 'gots service start'.`)
  }
  return { ok: true, message: lines.join("\n") }
}
