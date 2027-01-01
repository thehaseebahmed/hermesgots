/**
 * Files a message names, served to the app (the plugin's `media.py`).
 *
 * A reply names a file with a `MEDIA:<path>` tag and a message the user sent names one on an
 * `<attachment>` line; the Previewer asks `POST media/url` for an address it can draw from, since an
 * `<img>` or a `<video>` can't send the Bearer key. The address carries an HMAC over that path, the
 * profile and an expiry ten minutes out, and `GET media` takes it in place of the key.
 *
 * Unlike Hermes, which serves any file its own path check allows, this host serves only what lies
 * in its scope: the folders added with `gots project add`, the worktrees its sessions run in, the
 * folders its chats run in, the files its sessions made for the user and the files the profile's
 * users attached. Symlinks are resolved before that check, and credential files are refused even
 * inside it.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { createReadStream } from "node:fs"
import { readFile, realpath, stat } from "node:fs/promises"
import path from "node:path"
import { Readable } from "node:stream"
import { ensurePrivateDir, writeJsonAtomic } from "../store/fs.ts"
import {
  attachmentsRoot,
  chatsRoot,
  mediaKeyPath,
  sessionFilesRoot,
  worktreesRoot,
} from "../store/paths.ts"

/** How long a minted address is good for, so a leaked one is worth one file for minutes. */
export const URL_LIFETIME_S = 10 * 60
export const URL_PARAM = "token"
/** What the platform plays or paints as it arrives is served larger than what downloads. */
export const STREAM_MAX_BYTES = 200 * 1024 * 1024
export const DOWNLOAD_MAX_BYTES = 25 * 1024 * 1024

export class MediaError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = "MediaError"
    this.status = status
  }
}

const IMAGE: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".avif": "image/avif",
  ".heic": "image/heic",
}
const VIDEO: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/x-m4v",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".ogv": "video/ogg",
}
const AUDIO: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/opus",
  ".flac": "audio/flac",
}
const TEXT: Record<string, string> = {
  ".txt": "text/plain",
  ".log": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".xml": "text/xml",
  ".json": "application/json",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
  ".yaml": "text/plain",
  ".yml": "text/plain",
  ".toml": "text/plain",
  ".ini": "text/plain",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".cjs": "text/javascript",
}
// Code carries no registered type of its own: plain text, which every browser shows whole.
const CODE = [
  ".py",
  ".rb",
  ".go",
  ".rs",
  ".c",
  ".h",
  ".cc",
  ".cpp",
  ".hpp",
  ".cs",
  ".java",
  ".kt",
  ".swift",
  ".ts",
  ".tsx",
  ".jsx",
  ".sh",
  ".bash",
  ".zsh",
  ".sql",
  ".php",
  ".lua",
  ".pl",
  ".r",
  ".scala",
  ".ex",
  ".exs",
  ".erl",
  ".hs",
  ".clj",
  ".vue",
  ".svelte",
  ".dart",
  ".zig",
]
const SERVED: Record<string, string> = {
  ...IMAGE,
  ...VIDEO,
  ...AUDIO,
  ...TEXT,
  ...Object.fromEntries(CODE.map((ext) => [ext, "text/plain"])),
}

export function contentType(file: string): string {
  return SERVED[path.extname(file).toLowerCase()] ?? "application/octet-stream"
}

const streams = (type: string) => /^(image|video|audio)\//.test(type)
const shownInline = (type: string) =>
  streams(type) ||
  type.startsWith("text/") ||
  type === "application/pdf" ||
  type === "application/json"

export function limitFor(type: string): number {
  return streams(type) ? STREAM_MAX_BYTES : DOWNLOAD_MAX_BYTES
}

// Folders and names that hold credentials: refused even inside a project (a home folder added whole
// holds them all), since a signed address can travel further than the key that asked for it. The
// agents' own sign-ins are among them: Claude Code's `~/.claude` and `~/.claude.json`, Codex's
// `~/.codex`, and the `gh` and `gcloud` folders under `~/.config`.
const SECRET_DIRS = new Set([
  ".git",
  ".ssh",
  ".gnupg",
  ".aws",
  ".azure",
  ".kube",
  ".docker",
  ".claude",
  ".codex",
  ".password-store",
])
const SECRET_CONFIG_DIRS = new Set(["gh", "gcloud"])
const SECRET_NAMES = [
  /^\.env(\..*)?$/i,
  /^\.netrc$/i,
  /^\.npmrc$/i,
  /^\.pypirc$/i,
  /^\.pgpass$/i,
  /^\.git-credentials$/i,
  /^\.claude\.json$/i,
  /credential/i,
  /^auth\.json$/i,
  /^hosts\.ya?ml$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
]

function isSecret(file: string): boolean {
  const parts = file.split(path.sep)
  const folders = parts.slice(0, -1)
  if (folders.some((part) => SECRET_DIRS.has(part))) return true
  if (
    folders.some((part, at) => part === ".config" && SECRET_CONFIG_DIRS.has(folders[at + 1] ?? ""))
  ) {
    return true
  }
  const name = parts.at(-1) ?? ""
  return SECRET_NAMES.some((re) => re.test(name))
}

async function real(dir: string): Promise<string | undefined> {
  try {
    return await realpath(dir)
  } catch {
    return undefined
  }
}

const within = (file: string, root: string) =>
  file !== root && file.startsWith(root.endsWith(path.sep) ? root : root + path.sep)

/**
 * The folders this host serves a profile's files from: the project folders it was given, and the
 * parts of `~/.gots` that hold work rather than settings: worktrees, chat folders, attachments and
 * the files its sessions made for the user.
 */
export function scopeRoots(home: string, profile: string, projectFolders: string[]): MediaScope {
  const work = [
    worktreesRoot(home),
    chatsRoot(home),
    attachmentsRoot(home, profile),
    sessionFilesRoot(home, profile),
  ]
  return { roots: [...projectFolders, ...work], work, home }
}

export interface MediaScope {
  /** Every folder a file may lie in. */
  roots: string[]
  /** The folders under `~/.gots` that hold work; nothing else under it is served. */
  work: string[]
  home: string
}

/**
 * The real path of a file this host may serve, with its type and size, or a refusal. Every refusal
 * reads "No such file." so a probe learns nothing about what lies outside the scope.
 */
export async function servableFile(
  requested: string,
  scope: MediaScope,
): Promise<{ path: string; type: string; size: number }> {
  const missing = new MediaError("No such file.", 404)
  if (typeof requested !== "string" || !path.isAbsolute(requested) || requested.includes("\0")) {
    throw missing
  }
  const file = await real(requested)
  if (!file) throw missing
  const roots = (await Promise.all(scope.roots.map(real))).filter((r): r is string => Boolean(r))
  if (!roots.some((root) => within(file, root))) throw missing
  // A project folder may hold `~/.gots` (a home folder added whole): its settings and keys stay out.
  const home = await real(scope.home)
  if (home && (file === home || within(file, home))) {
    const work = (await Promise.all(scope.work.map(real))).filter((r): r is string => Boolean(r))
    if (!work.some((root) => within(file, root))) throw missing
  }
  if (isSecret(file)) throw missing
  let info
  try {
    info = await stat(file)
  } catch {
    throw missing
  }
  if (!info.isFile()) throw missing
  const type = contentType(file)
  const limit = limitFor(type)
  if (info.size > limit) {
    const what = streams(type) ? "media" : "a file that downloads"
    throw new MediaError(
      `${path.basename(file)} is larger than the ${limit / (1024 * 1024)} MB limit for ${what}.`,
      413,
    )
  }
  return { path: file, type, size: info.size }
}

// The host's signing secret, read once.
const keys = new Map<string, Buffer>()

export async function signingKey(home: string): Promise<Buffer> {
  const known = keys.get(home)
  if (known) return known
  const file = mediaKeyPath(home)
  try {
    const held = JSON.parse(await readFile(file, "utf8")) as { key?: unknown }
    if (typeof held.key === "string" && /^[0-9a-f]{64}$/.test(held.key)) {
      const key = Buffer.from(held.key, "hex")
      keys.set(home, key)
      return key
    }
  } catch {
    // Made below.
  }
  await ensurePrivateDir(home)
  const fresh = randomBytes(32)
  await writeJsonAtomic(file, { key: fresh.toString("hex") })
  keys.set(home, fresh)
  return fresh
}

function signature(key: Buffer, filePath: string, profile: string, expires: number): string {
  return createHmac("sha256", key).update(`${expires}\n${profile}\n${filePath}`).digest("hex")
}

export function mint(
  key: Buffer,
  filePath: string,
  profile: string,
  nowMs = Date.now(),
): { token: string; expires: number } {
  const expires = Math.floor(nowMs / 1000) + URL_LIFETIME_S
  return { token: `${expires}.${signature(key, filePath, profile, expires)}`, expires }
}

export function covers(
  key: Buffer,
  token: string,
  filePath: string,
  profile: string,
  nowMs = Date.now(),
): boolean {
  const [expires, sig, ...rest] = (token ?? "").split(".")
  if (rest.length || !/^\d+$/.test(expires ?? "") || !/^[0-9a-f]{64}$/.test(sig ?? "")) return false
  if (Number(expires) <= Math.floor(nowMs / 1000)) return false
  const expected = Buffer.from(signature(key, filePath, profile, Number(expires)), "hex")
  return timingSafeEqual(expected, Buffer.from(sig, "hex"))
}

function disposition(name: string): string {
  const ascii = name.replace(/[^A-Za-z0-9._ ()-]/g, "_")
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

/** The file as an HTTP answer, the span asked for where a `Range` names one so a clip seeks. */
export function fileResponse(
  file: { path: string; type: string; size: number },
  range: string | undefined,
): Response {
  const headers = new Headers({
    "content-type": file.type,
    "accept-ranges": "bytes",
    "cache-control": `private, max-age=${URL_LIFETIME_S}`,
    "x-content-type-options": "nosniff",
  })
  if (!shownInline(file.type))
    headers.set("content-disposition", disposition(path.basename(file.path)))
  // A page or a drawing opened at this address runs nothing on the host's origin.
  if (file.type === "text/html" || file.type === "image/svg+xml") {
    headers.set("content-security-policy", "sandbox")
  }
  let start = 0
  let end = file.size - 1
  let status = 200
  const asked = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
  if (range && asked && (asked[1] || asked[2])) {
    if (asked[1]) {
      start = Number(asked[1])
      end = asked[2] ? Math.min(Number(asked[2]), file.size - 1) : file.size - 1
    } else {
      start = Math.max(0, file.size - Number(asked[2]))
    }
    if (start > end || start >= file.size) {
      headers.set("content-range", `bytes */${file.size}`)
      return new Response(null, { status: 416, headers })
    }
    status = 206
    headers.set("content-range", `bytes ${start}-${end}/${file.size}`)
  }
  const length = file.size === 0 ? 0 : end - start + 1
  headers.set("content-length", String(length))
  if (length === 0) return new Response(null, { status, headers })
  const body = Readable.toWeb(createReadStream(file.path, { start, end })) as ReadableStream
  return new Response(body, { status, headers })
}
