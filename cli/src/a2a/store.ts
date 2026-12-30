import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { SCHEMA_VERSION } from "../model/types.ts"
import { readSchemaJson, writeJsonAtomic, WriteQueue } from "../store/fs.ts"
import { a2aPath } from "../store/paths.ts"

/**
 * Where a peer asks this host to report a finished task. One per task: a peer that wants to know
 * about two tasks asks twice.
 */
export interface A2aPushRecord {
  url: string
  createdAt: number
}

/** One peer this host's agent may call: another A2A agent, reached from `a2a_call`. */
export interface A2aPeerRecord {
  url: string
  token: string | null
  addedAt: number
}

/** What one profile says to A2A peers: its own token, the project its tasks run in, and its peers. */
export interface A2aProfileRecord {
  token: string | null
  tokenCreatedAt: number | null
  projectId: string | null
  peers: Record<string, A2aPeerRecord>
  push: Record<string, A2aPushRecord>
}

export interface A2aFile {
  schema: number
  profiles: Record<string, A2aProfileRecord>
  /** How long a send waits before it answers `WORKING` and leaves the task to `GetTask`. */
  replySeconds: number
}

export const A2A_FILE_NAME = "a2a.json"
export const DEFAULT_REPLY_SECONDS = 100
/** The caller blocks for 120 s, so this host answers first. */
export const MAX_REPLY_SECONDS = 110

const queue = new WriteQueue()

function emptyProfile(): A2aProfileRecord {
  return { token: null, tokenCreatedAt: null, projectId: null, peers: {}, push: {} }
}

function emptyFile(): A2aFile {
  return { schema: SCHEMA_VERSION, profiles: {}, replySeconds: DEFAULT_REPLY_SECONDS }
}

/** A peer token: 32 random bytes, url-safe, so a Hermes `a2a_agents` entry takes it as it is. */
export function mintPeerToken(): string {
  return randomBytes(32).toString("base64url")
}

export async function readA2a(home: string): Promise<A2aFile> {
  const stored = await readSchemaJson<A2aFile>(a2aPath(home), SCHEMA_VERSION)
  if (!stored) return emptyFile()
  return {
    schema: SCHEMA_VERSION,
    replySeconds:
      typeof stored.replySeconds === "number" && stored.replySeconds > 0
        ? Math.min(stored.replySeconds, MAX_REPLY_SECONDS)
        : DEFAULT_REPLY_SECONDS,
    profiles: stored.profiles ?? {},
  }
}

/** Reads, hands the file to `change`, and writes it back under the file's own lock. */
export async function writeA2a(
  home: string,
  change: (file: A2aFile) => A2aFile | void,
): Promise<A2aFile> {
  const target = a2aPath(home)
  return queue.run(target, async () => {
    const before = await readA2a(home)
    const after = change(before) ?? before
    await writeJsonAtomic(target, after)
    return after
  })
}

/**
 * The same file, read without waiting: the agent's session is built in one synchronous step, and a
 * missing or unreadable file means this profile has no peers.
 */
export function readA2aSync(home: string): A2aFile {
  try {
    const parsed = JSON.parse(readFileSync(a2aPath(home), "utf8")) as A2aFile
    return {
      schema: SCHEMA_VERSION,
      replySeconds:
        typeof parsed.replySeconds === "number" && parsed.replySeconds > 0
          ? Math.min(parsed.replySeconds, MAX_REPLY_SECONDS)
          : DEFAULT_REPLY_SECONDS,
      profiles: parsed.profiles ?? {},
    }
  } catch {
    return emptyFile()
  }
}

export function a2aProfile(file: A2aFile, profileName: string): A2aProfileRecord {
  return file.profiles[profileName] ?? emptyProfile()
}

export function hasToken(file: A2aFile, profileName: string): boolean {
  const token = a2aProfile(file, profileName).token
  return typeof token === "string" && token.length > 0
}

/** True when the profile's agent may reach out, which is what widens its tool list. */
export function peersOf(file: A2aFile, profileName: string): Record<string, A2aPeerRecord> {
  return a2aProfile(file, profileName).peers
}
