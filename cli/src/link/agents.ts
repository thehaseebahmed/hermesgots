import { execFile } from "node:child_process"
import { promisify } from "node:util"
import type { AgentKind, DetectedAgent } from "../model/types.ts"

const execFileAsync = promisify(execFile)

async function whichBinary(name: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("which", [name], { timeout: 5000 })
    const first = stdout.trim().split(/\r?\n/)[0]
    return first || null
  } catch {
    return null
  }
}

async function readVersion(bin: string): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, ["--version"], { timeout: 5000 })
    const line = (stdout || stderr).trim().split(/\r?\n/)[0]
    return line || null
  } catch {
    return null
  }
}

export function agentDisplayName(kind: AgentKind): string {
  return kind === "claude" ? "Claude" : "Codex"
}

export async function detectInstalledAgents(): Promise<DetectedAgent[]> {
  const kinds: AgentKind[] = ["claude", "codex"]
  const results = await Promise.all(
    kinds.map(async (kind): Promise<DetectedAgent | null> => {
      const bin = await whichBinary(kind)
      if (!bin) return null
      const version = await readVersion(bin)
      return { kind, path: bin, version }
    }),
  )
  return results.filter((entry): entry is DetectedAgent => entry !== null)
}
