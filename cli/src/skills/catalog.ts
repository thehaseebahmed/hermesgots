/**
 * The skills Claude Code can run for a profile, read the way the app reads a Hermes host's: the
 * Gots plugin's `GET skills` list and `GET skills/<name>` sheet (`plugin/skill_catalog.py`).
 *
 * A Claude profile on this host shares the one Claude Code config, so its skills are that config's:
 * the user's own (`<config>/skills/<name>/SKILL.md`) and those of the plugins it has installed and
 * enabled (`<plugin>/skills/<name>/SKILL.md`, named `<plugin>:<name>`). A project's own
 * `.claude/skills` belong to that project's worktree, not to the profile, so they aren't listed.
 *
 * Read-only: Claude Code has no per-skill switch, so every row is on and none is switchable, and
 * nothing here writes. Every read is best-effort, like the plugin's: a file that can't be read makes
 * its row say why rather than failing the list.
 */
import type { Dirent } from "node:fs"
import { readFile, readdir, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

/** A SKILL.md over this is refused rather than read whole into a JSON answer (the plugin's bound). */
export const MAX_SKILL_BYTES = 1_000_000

const NOT_FOUND = "Skill '%s' isn't on this bot."
const NO_SKILL_MD = "Skill '%s' has no SKILL.md."
const READ_FAILED = "Failed to read skill '%s'."
const TOO_LARGE = "Skill '%s' is too large to open here."

// Claude Code's own rule for a skill's `name`: lowercase letters, digits and hyphens, at most 64.
const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

export type SkillOrigin = "yours" | "plugin"

/** One row in the shape `plugin/skill_catalog.py` reads and the app's `skills_view` route answers. */
export interface SkillRow {
  name: string
  description: string
  category: string | null
  origin: SkillOrigin
  enabled: true
  loadError: string | null
  switchable: false
}

export interface SkillSheet extends SkillRow {
  /** Its SKILL.md as it is on disk. */
  content: string
}

export class SkillError extends Error {
  readonly status: 404 | 413 | 500
  readonly code: string
  constructor(message: string, status: 404 | 413 | 500, code: string) {
    super(message)
    this.name = "SkillError"
    this.status = status
    this.code = code
  }
}

const say = (template: string, name: string) => template.replace("%s", name)

/** Where Claude Code keeps its config: `CLAUDE_CONFIG_DIR`, else `~/.claude`. */
export function claudeConfigDir(
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): string {
  const override = env.CLAUDE_CONFIG_DIR?.trim()
  return override ? path.resolve(override) : path.join(home, ".claude")
}

/** A skill folder found on disk, before its SKILL.md is read. */
interface Found {
  dir: string
  /** The folder's own name, which names the skill when its frontmatter doesn't. */
  folder: string
  origin: SkillOrigin
  /** The plugin's name, for a plugin's skill. */
  plugin?: string
}

/**
 * The `name` and `description` of a SKILL.md's YAML frontmatter, read without a YAML library: the
 * two keys are top-level scalars, plain, quoted or block (`>` / `|`). Anything else is ignored.
 */
export function readFrontmatter(text: string): { name?: string; description?: string } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/)
  if (lines[0]?.trim() !== "---") return {}
  const end = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line))
  if (end < 0) return {}
  const body = lines.slice(1, end)
  const out: { name?: string; description?: string } = {}
  for (let i = 0; i < body.length; i++) {
    const match = /^(name|description)\s*:(.*)$/.exec(body[i])
    if (!match) continue
    const key = match[1] as "name" | "description"
    const raw = match[2].trim()
    if (/^[>|][+-]?\d*$/.test(raw)) {
      const block: string[] = []
      while (i + 1 < body.length && (/^\s/.test(body[i + 1]) || body[i + 1].trim() === "")) {
        block.push(body[++i].trim())
      }
      while (block.length > 0 && block[block.length - 1] === "") block.pop()
      out[key] = raw.startsWith(">")
        ? block
            .join("\n")
            .replace(/([^\n])\n(?=[^\n])/g, "$1 ")
            .trim()
        : block.join("\n")
      continue
    }
    out[key] = scalar(raw)
  }
  return out
}

function scalar(raw: string): string {
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    try {
      return String(JSON.parse(raw))
    } catch {
      return raw.slice(1, -1)
    }
  }
  if (raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'")) {
    return raw.slice(1, -1).replace(/''/g, "'")
  }
  // A plain scalar ends at a comment.
  return raw.replace(/\s+#.*$/, "")
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as unknown
  } catch {
    return undefined
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

async function isDir(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory()
  } catch {
    return false
  }
}

/** The skill folders directly under `root`, following links the way Claude Code does. */
async function skillDirs(root: string): Promise<{ dir: string; folder: string }[]> {
  let entries: Dirent[]
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
  const found: { dir: string; folder: string }[] = []
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue
    const dir = path.join(root, entry.name)
    if (entry.isDirectory() || (entry.isSymbolicLink() && (await isDir(dir)))) {
      found.push({ dir, folder: entry.name })
    }
  }
  return found
}

/** `child` resolved against `root`, or undefined where it would leave it. */
function inside(root: string, child: string): string | undefined {
  const target = path.resolve(root, child)
  const rel = path.relative(root, target)
  if (rel.startsWith("..") || path.isAbsolute(rel)) return undefined
  return target
}

/**
 * The plugins Claude Code would load for every project: installed at user scope
 * (`plugins/installed_plugins.json`, either of its two shapes) and switched on in the user's
 * `settings.json` (`enabledPlugins`).
 */
async function enabledPlugins(configDir: string): Promise<{ id: string; root: string }[]> {
  const settings = await readJson(path.join(configDir, "settings.json"))
  const enabled: Record<string, unknown> =
    isObject(settings) && isObject(settings.enabledPlugins) ? settings.enabledPlugins : {}
  const installed = await readJson(path.join(configDir, "plugins", "installed_plugins.json"))
  const plugins: Record<string, unknown> =
    isObject(installed) && isObject(installed.plugins) ? installed.plugins : {}
  const out: { id: string; root: string }[] = []
  for (const [id, record] of Object.entries(plugins)) {
    if (enabled[id] !== true) continue
    const installs = Array.isArray(record) ? record : [record]
    const install = installs.find(
      (one) =>
        isObject(one) &&
        typeof one.installPath === "string" &&
        one.installPath &&
        (one.scope === undefined || one.scope === "user"),
    ) as { installPath: string } | undefined
    if (install) out.push({ id, root: path.resolve(configDir, install.installPath) })
  }
  return out
}

/** One plugin's skill folders: its `skills/` and any further folders its manifest names. */
async function pluginSkillDirs(plugin: { id: string; root: string }): Promise<Found[]> {
  const manifest = await readJson(path.join(plugin.root, ".claude-plugin", "plugin.json"))
  const named = isObject(manifest) && typeof manifest.name === "string" ? manifest.name.trim() : ""
  const name = named || plugin.id.split("@")[0]
  const declared = isObject(manifest) ? manifest.skills : undefined
  const extra = (Array.isArray(declared) ? declared : [declared]).filter(
    (one): one is string => typeof one === "string" && one.length > 0,
  )
  const roots = new Set<string>([path.join(plugin.root, "skills")])
  for (const one of extra) {
    const target = inside(plugin.root, one)
    if (target) roots.add(target)
  }
  const found: Found[] = []
  for (const root of roots) {
    // A manifest may name one skill's own folder rather than a folder of skills.
    if (await isFile(path.join(root, "SKILL.md"))) {
      found.push({ dir: root, folder: path.basename(root), origin: "plugin", plugin: name })
      continue
    }
    for (const dir of await skillDirs(root)) found.push({ ...dir, origin: "plugin", plugin: name })
  }
  return found
}

async function isFile(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile()
  } catch {
    return false
  }
}

async function discover(configDir: string): Promise<Found[]> {
  const own: Found[] = (await skillDirs(path.join(configDir, "skills"))).map((dir) => ({
    ...dir,
    origin: "yours",
  }))
  const fromPlugins: Found[] = []
  for (const plugin of await enabledPlugins(configDir)) {
    fromPlugins.push(...(await pluginSkillDirs(plugin)))
  }
  return [...own, ...fromPlugins]
}

/** A SKILL.md's text, or why it can't be read, in the words the row shows. */
async function readSkillMd(
  dir: string,
  label: string,
): Promise<{ text: string } | { error: SkillError }> {
  const file = path.join(dir, "SKILL.md")
  let size: number
  try {
    const info = await stat(file)
    if (!info.isFile()) throw Object.assign(new Error("not a file"), { code: "ENOENT" })
    size = info.size
  } catch (err) {
    const missing = (err as NodeJS.ErrnoException).code === "ENOENT"
    return {
      error: missing
        ? new SkillError(say(NO_SKILL_MD, label), 404, "not_found")
        : new SkillError(say(READ_FAILED, label), 500, "read_failed"),
    }
  }
  if (size > MAX_SKILL_BYTES) {
    return { error: new SkillError(say(TOO_LARGE, label), 413, "too_large") }
  }
  try {
    return { text: await readFile(file, "utf8") }
  } catch {
    return { error: new SkillError(say(READ_FAILED, label), 500, "read_failed") }
  }
}

interface Read {
  row: SkillRow
  text?: string
  error?: SkillError
}

async function readOne(found: Found): Promise<Read> {
  const named = (own: string) => (found.plugin ? `${found.plugin}:${own}` : own)
  const read = await readSkillMd(found.dir, named(found.folder))
  const front = "text" in read ? readFrontmatter(read.text) : {}
  const row: SkillRow = {
    name: named(front.name && SKILL_NAME.test(front.name) ? front.name : found.folder),
    description: front.description ?? "",
    category: found.plugin ?? null,
    origin: found.origin,
    enabled: true,
    loadError: "error" in read ? read.error.message : null,
    switchable: false,
  }
  return "text" in read ? { row, text: read.text } : { row, error: read.error }
}

/** Every skill, the user's own first where two share a name, sorted by name. */
async function readAll(configDir: string): Promise<Read[]> {
  const reads = await Promise.all((await discover(configDir)).map(readOne))
  const byName = new Map<string, Read>()
  for (const read of reads) if (!byName.has(read.row.name)) byName.set(read.row.name, read)
  return [...byName.values()].sort((a, b) => a.row.name.localeCompare(b.row.name))
}

/** The skills this host's Claude Code can run. */
export async function listSkills(configDir: string): Promise<SkillRow[]> {
  return (await readAll(configDir)).map((read) => read.row)
}

/** One skill's row and its SKILL.md, found by its listed name and never by a path. */
export async function viewSkill(configDir: string, name: string): Promise<SkillSheet> {
  const read = (await readAll(configDir)).find((one) => one.row.name === name)
  if (!read) throw new SkillError(say(NOT_FOUND, name), 404, "not_found")
  if (read.error || read.text === undefined) {
    throw read.error ?? new SkillError(say(READ_FAILED, name), 500, "read_failed")
  }
  return { ...read.row, content: read.text }
}
