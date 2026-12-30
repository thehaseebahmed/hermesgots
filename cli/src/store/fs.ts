import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import {
  chmod,
  link,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

export class StorageCorruptionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StorageCorruptionError"
  }
}

export class WriteQueue {
  #tails = new Map<string, Promise<void>>()

  async run<T>(filePath: string, task: () => Promise<T>): Promise<T> {
    const key = path.resolve(filePath)
    const prev = this.#tails.get(key) ?? Promise.resolve()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = prev.then(() => gate)
    this.#tails.set(key, tail)
    await prev
    try {
      return await task()
    } finally {
      release()
      if (this.#tails.get(key) === tail) {
        this.#tails.delete(key)
      }
    }
  }
}

export async function ensurePrivateDir(dirPath: string): Promise<void> {
  await mkdir(dirPath, { recursive: true, mode: 0o700 })
  await chmod(dirPath, 0o700)
}

export async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const dir = path.dirname(filePath)
  await ensurePrivateDir(dir)
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`,
  )
  const encoded = `${JSON.stringify(value, null, 2)}\n`
  const handle = await open(tmpPath, "w", 0o600)
  try {
    await handle.writeFile(encoded, "utf8")
  } finally {
    await handle.close()
  }
  try {
    await rename(tmpPath, filePath)
    await chmod(filePath, 0o600)
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {})
    throw err
  }
}

export async function readSchemaJson<T extends { schema: number }>(
  filePath: string,
  expectedSchema: number,
): Promise<T | null> {
  let raw: string
  try {
    raw = await readFile(filePath, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null
    throw err
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new StorageCorruptionError(`Corrupt JSON in ${filePath}`)
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new StorageCorruptionError(`Expected JSON object in ${filePath}`)
  }
  const schema = (parsed as { schema?: unknown }).schema
  if (schema !== expectedSchema) {
    throw new StorageCorruptionError(
      `Unsupported schema ${String(schema)} in ${filePath} (expected ${expectedSchema})`,
    )
  }
  return parsed as T
}

export async function deleteIfExists(filePath: string): Promise<void> {
  try {
    await unlink(filePath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
  }
}

export async function repairTrailingJsonl(filePath: string): Promise<void> {
  let raw: string
  try {
    raw = await readFile(filePath, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return
    throw err
  }
  if (!raw) return

  const lines = raw.split("\n")
  const hasTrailingNewline = raw.endsWith("\n")
  if (hasTrailingNewline) lines.pop()

  const validLines: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) {
      if (i < lines.length - 1) continue
      break
    }
    try {
      JSON.parse(line)
      validLines.push(line)
    } catch {
      if (i === lines.length - 1) {
        // Drop a half-written trailing line from an interrupted write.
        break
      }
      throw new StorageCorruptionError(`Corrupt JSONL line ${i + 1} in ${filePath}`)
    }
  }

  const repaired = validLines.length > 0 ? `${validLines.join("\n")}\n` : ""
  if (repaired !== raw) {
    await writeFile(filePath, repaired, { encoding: "utf8", mode: 0o600 })
  }
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"
  }
}

export async function readProcessStartId(pid: number): Promise<string | null> {
  if (!Number.isInteger(pid) || pid <= 0) return null
  try {
    if (process.platform === "linux") {
      const raw = await readFile(`/proc/${pid}/stat`, "utf8")
      const closeParen = raw.lastIndexOf(")")
      if (closeParen < 0) return null
      const fields = raw
        .slice(closeParen + 1)
        .trim()
        .split(/\s+/)
      // Field 22 in /proc/<pid>/stat is starttime (index 19 after comm + ')').
      const start = fields[19]
      return start && start.length > 0 ? start : null
    }
    if (process.platform === "darwin") {
      const { stdout } = await execFileAsync("ps", ["-o", "lstart=", "-p", String(pid)])
      const trimmed = stdout.trim()
      return trimmed.length > 0 ? trimmed : null
    }
  } catch {
    return null
  }
  return null
}

async function tryTakeLock(lockFilePath: string, token: string): Promise<boolean> {
  const dir = path.dirname(lockFilePath)
  const tmpPath = path.join(
    dir,
    `.${path.basename(lockFilePath)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`,
  )
  const procStart = await readProcessStartId(process.pid)
  const payload = JSON.stringify({
    pid: process.pid,
    startedAt: Date.now(),
    ...(procStart ? { procStart } : {}),
    token,
  })
  const handle = await open(tmpPath, "w", 0o600)
  try {
    await handle.writeFile(payload, "utf8")
  } finally {
    await handle.close()
  }
  try {
    // Hard-link atomically publishes the fully written lockfile or fails with EEXIST.
    await link(tmpPath, lockFilePath)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false
    throw err
  } finally {
    await unlink(tmpPath).catch(() => {})
  }
}

interface LockFileData {
  pid?: unknown
  procStart?: unknown
  token?: unknown
}

async function readLockFileWithRetry(lockFilePath: string): Promise<LockFileData | null> {
  for (let i = 0; i < 2; i++) {
    try {
      const info = await stat(lockFilePath)
      if (!info.isFile()) return null
      return JSON.parse(await readFile(lockFilePath, "utf8")) as LockFileData
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null
      if (i === 0) {
        await new Promise((resolve) => setTimeout(resolve, 50))
        continue
      }
      return null
    }
  }
  return null
}

export async function acquireServiceLock(lockFilePath: string): Promise<() => Promise<void>> {
  await ensurePrivateDir(path.dirname(lockFilePath))
  const token = randomBytes(16).toString("hex")
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await tryTakeLock(lockFilePath, token)) {
      let released = false
      return async () => {
        if (released) return
        released = true
        try {
          const current = JSON.parse(await readFile(lockFilePath, "utf8")) as LockFileData
          if (current.token === token) {
            await deleteIfExists(lockFilePath)
          }
        } catch {
          // Lock vanished or replaced; do not unlink another owner's lockfile.
        }
      }
    }
    const parsed = await readLockFileWithRetry(lockFilePath)
    const ownerPid = typeof parsed?.pid === "number" ? parsed.pid : undefined
    if (ownerPid !== undefined && isPidAlive(ownerPid)) {
      const recordedStart =
        typeof parsed?.procStart === "string" && parsed.procStart.length > 0
          ? parsed.procStart
          : undefined
      if (recordedStart) {
        const currentStart = await readProcessStartId(ownerPid)
        if (currentStart !== null && currentStart !== recordedStart) {
          // PID was reused by an unrelated process after a crash or reboot.
          await deleteIfExists(lockFilePath)
          continue
        }
      }
      throw new Error(`Another gots service is already running (pid ${ownerPid})`)
    }
    await deleteIfExists(lockFilePath)
  }
  throw new Error(`Could not acquire service lock at ${lockFilePath}`)
}

const FILE_LOCK_STALE_MS = 30_000
const FILE_LOCK_WAIT_MS = 10_000

/**
 * Runs `task` holding an exclusive lock file, so separate processes (the service and a
 * `gots` command) take turns on the same data. A lock whose owner died, or that is older than
 * any write takes, is broken.
 */
export async function withFileLock<T>(lockFilePath: string, task: () => Promise<T>): Promise<T> {
  await ensurePrivateDir(path.dirname(lockFilePath))
  const token = `${process.pid}:${randomBytes(8).toString("hex")}`
  const deadline = Date.now() + FILE_LOCK_WAIT_MS
  for (;;) {
    try {
      const handle = await open(lockFilePath, "wx", 0o600)
      try {
        await handle.writeFile(token, "utf8")
      } finally {
        await handle.close()
      }
      break
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err
    }
    const owner = await readFile(lockFilePath, "utf8").catch(() => "")
    const ownerPid = Number(owner.split(":", 1)[0])
    const age = await stat(lockFilePath).then(
      (info) => Date.now() - info.mtimeMs,
      () => 0,
    )
    if (
      (owner && Number.isInteger(ownerPid) && !isPidAlive(ownerPid)) ||
      age > FILE_LOCK_STALE_MS
    ) {
      await deleteIfExists(lockFilePath)
      continue
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${path.basename(lockFilePath)}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  try {
    return await task()
  } finally {
    const current = await readFile(lockFilePath, "utf8").catch(() => "")
    if (current === token) await deleteIfExists(lockFilePath)
  }
}
