import { open, stat } from "node:fs/promises"
import type { AccessEntry } from "../api/access-log.ts"

const TAIL_READ_BYTES = 1024 * 1024
const FOLLOW_INTERVAL_MS = 250

function parseEntry(line: string): AccessEntry | null {
  try {
    const raw = JSON.parse(line) as Partial<AccessEntry>
    if (
      typeof raw.at !== "string" ||
      typeof raw.method !== "string" ||
      typeof raw.path !== "string" ||
      typeof raw.status !== "number" ||
      typeof raw.ms !== "number"
    ) {
      return null
    }
    return raw as AccessEntry
  } catch {
    return null
  }
}

/** `09:37:29  GET     200    12ms  /v1/runs`, in the reader's local time. */
export function formatAccessEntry(entry: AccessEntry): string {
  const at = new Date(entry.at)
  const pad = (n: number) => String(n).padStart(2, "0")
  const time = Number.isNaN(at.getTime())
    ? entry.at
    : `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
  const ms = `${Math.round(entry.ms)}ms`
  return `${time}  ${entry.method.padEnd(7)} ${String(entry.status).padEnd(4)} ${ms.padStart(7)}  ${entry.path}`
}

async function readRange(filePath: string, start: number, end: number): Promise<string> {
  if (end <= start) return ""
  const handle = await open(filePath, "r")
  try {
    const buffer = Buffer.alloc(end - start)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start)
    return buffer.subarray(0, bytesRead).toString("utf8")
  } finally {
    await handle.close()
  }
}

async function readTail(filePath: string): Promise<AccessEntry[]> {
  const size = await stat(filePath).then(
    (info) => info.size,
    () => -1,
  )
  if (size <= 0) return []
  const start = Math.max(0, size - TAIL_READ_BYTES)
  const lines = (await readRange(filePath, start, size)).split("\n")
  // A read that starts mid-file begins mid-line.
  if (start > 0) lines.shift()
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseEntry)
    .filter((entry): entry is AccessEntry => entry !== null)
}

/**
 * The last `count` requests, oldest first; none when there is no log yet. Just after a rollover
 * the current file holds only a few, so the rolled-over `.1` file fills in the older ones.
 */
export async function readRecentAccess(filePath: string, count: number): Promise<AccessEntry[]> {
  if (count <= 0) return []
  const current = await readTail(filePath)
  if (current.length >= count) return current.slice(-count)
  const older = await readTail(`${filePath}.1`)
  return [...older, ...current].slice(-count)
}

/**
 * Calls `onEntry` for each request written after now, until `signal` aborts. Starts again from
 * the top when the file is rotated or created.
 */
export async function followAccess(
  filePath: string,
  onEntry: (entry: AccessEntry) => void,
  options: { signal: AbortSignal; intervalMs?: number },
): Promise<void> {
  const intervalMs = options.intervalMs ?? FOLLOW_INTERVAL_MS
  let offset = await stat(filePath).then(
    (info) => info.size,
    () => 0,
  )
  let partial = ""
  // One listener for the whole follow, so a long-running `gots logs` doesn't gather one per tick.
  let wake: (() => void) | undefined
  const onAbort = () => wake?.()
  options.signal.addEventListener("abort", onAbort, { once: true })
  try {
    while (!options.signal.aborted) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, intervalMs)
        wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
      wake = undefined
      if (options.signal.aborted) break
      const size = await stat(filePath).then(
        (info) => info.size,
        () => 0,
      )
      if (size < offset) {
        offset = 0
        partial = ""
      }
      if (size === offset) continue
      const text = partial + (await readRange(filePath, offset, size))
      offset = size
      const lines = text.split("\n")
      partial = lines.pop() ?? ""
      for (const line of lines) {
        const entry = parseEntry(line.trim())
        if (entry) onEntry(entry)
      }
    }
  } finally {
    options.signal.removeEventListener("abort", onAbort)
  }
}
