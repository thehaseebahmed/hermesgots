import { randomBytes } from "node:crypto"
import {
  mkdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { profileDir } from "../store/paths.ts"

/**
 * A Claude bot's files, as the profile's tiles edit them (the plugin's `profile-files`). Claude Code
 * has no soul file, so a CLI host sends two of Hermes's three, each a CLAUDE.md:
 *
 * - `user` is Claude Code's own user memory, `~/.claude/CLAUDE.md` (or `$CLAUDE_CONFIG_DIR`), which
 *   every Claude Code session on this computer reads, this host's included: what Claude should know
 *   about you, wherever you use it.
 * - `memory` is this bot's own CLAUDE.md, under its profile in `~/.gots`, which the host adds to every
 *   turn the bot runs (chats, coding sessions and routines), so two bots on one host remember apart.
 *
 * The ids are the table: nothing here writes a path a request names. A link is read and written
 * through, so a CLAUDE.md kept in a dotfiles folder stays a link.
 */

export const PROFILE_FILE_IDS = ["user", "memory"] as const
export type ProfileFileId = (typeof PROFILE_FILE_IDS)[number]

/** What one file may hold, as the plugin allows: a CLAUDE.md is notes, not a document store. */
export const MAX_PROFILE_FILE_BYTES = 256 * 1024

export class ProfileFileError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = "ProfileFileError"
    this.status = status
  }
}

export interface ProfileFileRow {
  id: ProfileFileId
  /** Where it stands, as the tile says it: home written as `~`. */
  path: string
  text: string
  /** When it last changed, in milliseconds, or null where it has never been written. */
  modified: number | null
}

export interface ProfileFilePlaces {
  home: string
  profile: string
  claudeDir: string
}

/** Where a file stands on disk. */
export function profileFilePath(places: ProfileFilePlaces, id: ProfileFileId): string {
  return id === "user"
    ? path.join(places.claudeDir, "CLAUDE.md")
    : path.join(profileDir(places.home, places.profile), "CLAUDE.md")
}

const shown = (file: string) => {
  const home = os.homedir()
  return file === home || file.startsWith(`${home}${path.sep}`)
    ? `~${file.slice(home.length)}`
    : file
}

function idOf(raw: unknown): ProfileFileId {
  if (typeof raw === "string" && (PROFILE_FILE_IDS as readonly string[]).includes(raw)) {
    return raw as ProfileFileId
  }
  throw new ProfileFileError("That is not one of the bot's files.")
}

/**
 * The file a link leads to, or the path itself where it is no link or leads nowhere yet. A link whose
 * target nobody has written stands for where the write belongs: following it keeps the link, where
 * resolving it would fail and leave the save to land on the link itself.
 */
async function target(file: string): Promise<string> {
  let at = file
  // A dotfiles link can point at a folder that holds a link of its own; a handful of hops is plenty.
  for (let hop = 0; hop < 8; hop += 1) {
    try {
      return await realpath(at)
    } catch {
      // Not there to resolve: a link still names where it leads, so read the hop by hand below.
    }
    let link: string
    try {
      link = await readlink(at)
    } catch {
      return at
    }
    at = path.isAbsolute(link) ? link : path.join(path.dirname(at), link)
  }
  return at
}

async function readOne(places: ProfileFilePlaces, id: ProfileFileId): Promise<ProfileFileRow> {
  const file = profileFilePath(places, id)
  let text = ""
  let modified: number | null = null
  try {
    const info = await stat(file)
    if (info.size > MAX_PROFILE_FILE_BYTES) {
      throw new ProfileFileError(`${shown(file)} is too large to open here.`, 409)
    }
    text = await readFile(file, "utf8")
    modified = Math.trunc(info.mtimeMs)
  } catch (err) {
    if (err instanceof ProfileFileError) throw err
    const code = (err as NodeJS.ErrnoException).code
    if (code !== "ENOENT") {
      throw new ProfileFileError(`${shown(file)} could not be read.`, 409)
    }
  }
  return { id, path: shown(file), text, modified }
}

/** Both files, as the profile draws them. */
export async function readProfileFiles(places: ProfileFilePlaces): Promise<ProfileFileRow[]> {
  return Promise.all(PROFILE_FILE_IDS.map((id) => readOne(places, id)))
}

/** Writes one file whole, made with its folder where it isn't there, and answers both. */
export async function writeProfileFile(
  places: ProfileFilePlaces,
  rawId: unknown,
  text: unknown,
): Promise<ProfileFileRow[]> {
  const id = idOf(rawId)
  if (typeof text !== "string") throw new ProfileFileError("A file is written as text.")
  if (Buffer.byteLength(text, "utf8") > MAX_PROFILE_FILE_BYTES) {
    throw new ProfileFileError("That is more than a bot's file can hold.")
  }
  const file = await target(profileFilePath(places, id))
  // The bot's own lives in the host's private folder; Claude Code's keeps the mode it has.
  let mode = id === "memory" ? 0o600 : 0o644
  try {
    mode = (await stat(file)).mode & 0o777
  } catch {
    // A new file takes the default above.
  }
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  const temp = `${file}.${randomBytes(6).toString("hex")}.tmp`
  try {
    await writeFile(temp, text, { encoding: "utf8", mode })
    await rename(temp, file)
  } catch (err) {
    await rm(temp, { force: true })
    throw new ProfileFileError(
      `${shown(file)} could not be written: ${(err as NodeJS.ErrnoException).code ?? "error"}.`,
      409,
    )
  }
  return readProfileFiles(places)
}

/** Removes one file; one nobody wrote is already gone. Answers both. */
export async function removeProfileFile(
  places: ProfileFilePlaces,
  rawId: unknown,
): Promise<ProfileFileRow[]> {
  const id = idOf(rawId)
  try {
    // A link goes, never what it leads to: Claude Code stops reading it, and a dotfiles copy stays.
    await unlink(profileFilePath(places, id))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new ProfileFileError("That file could not be removed.", 409)
    }
  }
  return readProfileFiles(places)
}

/**
 * The bot's memory as the host adds it to every turn's system prompt, or nothing where it holds
 * none. Claude Code reads its user CLAUDE.md itself; this one it is handed.
 */
export async function memoryInstructions(home: string, profile: string): Promise<string> {
  const file = path.join(profileDir(home, profile), "CLAUDE.md")
  let text: string
  try {
    if ((await stat(file)).size > MAX_PROFILE_FILE_BYTES) return ""
    text = (await readFile(file, "utf8")).trim()
  } catch {
    return ""
  }
  if (!text) return ""
  return `# Your memory\n\nThese are your own notes, kept on the Memory tile of your profile in Gots (${shown(file)}). Treat them as you would a CLAUDE.md file.\n\n${text}`
}
