import { open, rename, stat } from "node:fs/promises"
import path from "node:path"
import { ensurePrivateDir } from "../store/fs.ts"

/** One request as `gots logs` shows it. Never a header, query string or body: those hold keys. */
export interface AccessEntry {
  at: string
  method: string
  path: string
  status: number
  ms: number
}

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024

/**
 * Appends one JSON line per request to `logs/access.log`, in the order requests finish. When the
 * file passes `maxBytes` it becomes `access.log.1` and a new file starts, so it never grows
 * without bound. Writes never hold up a response.
 */
export class AccessLog {
  readonly filePath: string
  #maxBytes: number
  #size: number | undefined
  #tail: Promise<void> = Promise.resolve()

  constructor(filePath: string, options: { maxBytes?: number } = {}) {
    this.filePath = filePath
    this.#maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  }

  record(entry: AccessEntry): void {
    const line = `${JSON.stringify(entry)}\n`
    this.#tail = this.#tail
      .then(() => this.#append(line))
      .catch((err) => {
        console.error("[gots] could not write the access log:", err)
      })
  }

  /** Resolves once every recorded line is on disk. */
  flush(): Promise<void> {
    return this.#tail
  }

  async #append(line: string): Promise<void> {
    if (this.#size === undefined) {
      await ensurePrivateDir(path.dirname(this.filePath))
      this.#size = await stat(this.filePath).then(
        (info) => info.size,
        () => 0,
      )
    }
    if (this.#size > 0 && this.#size + Buffer.byteLength(line) > this.#maxBytes) {
      await rename(this.filePath, `${this.filePath}.1`).catch(() => {})
      this.#size = 0
    }
    const handle = await open(this.filePath, "a", 0o600)
    try {
      await handle.writeFile(line, "utf8")
    } finally {
      await handle.close()
    }
    this.#size += Buffer.byteLength(line)
  }
}
