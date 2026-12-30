import path from "node:path"

const SESSION_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/

export class InvalidIdError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "InvalidIdError"
  }
}

export function validateSessionId(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new InvalidIdError("Session id must be a string")
  }
  if (!SESSION_ID_RE.test(raw) || raw === "." || raw === "..") {
    throw new InvalidIdError("Invalid session id")
  }
  return raw
}

export function safePathSegment(raw: unknown): string {
  const id = validateSessionId(raw)
  return id.replace(
    /[^A-Za-z0-9_-]/g,
    (ch) => `~${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  )
}

export function safeChildPath(baseDir: string, rawId: unknown): string {
  const root = path.resolve(baseDir)
  const target = path.resolve(root, safePathSegment(rawId))
  if (!target.startsWith(root + path.sep)) {
    throw new InvalidIdError("Resolved path escapes base directory")
  }
  return target
}
