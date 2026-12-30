import { existsSync } from "node:fs"
import { readdir, readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { detectInstalledAgents } from "../link/agents.ts"
import { DEFAULT_BIND_HOST, probeHost, urlHost } from "../model/bind.ts"
import { isTerminalRunStatus, type RunMeta } from "../model/runs.ts"
import type { DetectedAgent } from "../model/types.ts"
import { HostStore } from "../store/host-store.ts"
import { jobsPath, runsRoot } from "../store/paths.ts"
import { describeClaudeConfig } from "./doctor.ts"

export interface StatusAgent {
  kind: "claude" | "codex"
  version: string | null
  config: string
}

export interface StatusReport {
  hostUrl: string | null
  serviceHealthy: boolean
  port: number
  /** The address the service binds, as `GOTS_SERVE_HOST` names it. */
  host: string
  agents: StatusAgent[]
  liveRuns: number
  nextRoutine: { name: string; at: string } | null
}

function describeAgentConfig(
  kind: "claude" | "codex",
  userHome: string,
  env: NodeJS.ProcessEnv,
): string {
  if (kind === "claude") return describeClaudeConfig(userHome, env).detail
  if (env.OPENAI_API_KEY?.trim()) return "OPENAI_API_KEY is set"
  if (existsSync(path.join(userHome, ".codex", "auth.json"))) {
    return "Codex auth file found (~/.codex/auth.json)"
  }
  return "No Codex auth file found; run `codex` once to sign in"
}

async function countLiveRuns(home: string, profiles: string[]): Promise<number> {
  let count = 0
  for (const profile of profiles) {
    const dir = runsRoot(home, profile)
    if (!existsSync(dir)) continue
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      try {
        const raw = await readFile(path.join(dir, entry.name, "meta.json"), "utf8")
        const meta = JSON.parse(raw) as Partial<RunMeta>
        if (meta.status && !isTerminalRunStatus(meta.status)) {
          count += 1
        }
      } catch {
        // Ignore unreadable run metadata.
      }
    }
  }
  return count
}

async function findNextRoutine(
  home: string,
  profiles: string[],
): Promise<{ name: string; at: string } | null> {
  let soonest: { name: string; at: string; ms: number } | null = null
  for (const profile of profiles) {
    const target = jobsPath(home, profile)
    if (!existsSync(target)) continue
    try {
      const parsed = JSON.parse(await readFile(target, "utf8")) as {
        jobs?: Array<{ name?: unknown; enabled?: unknown; next_run_at?: unknown }>
      }
      for (const job of parsed.jobs ?? []) {
        if (job.enabled === false || typeof job.next_run_at !== "string") continue
        const ms = Date.parse(job.next_run_at)
        if (Number.isNaN(ms)) continue
        if (!soonest || ms < soonest.ms) {
          soonest = {
            name: typeof job.name === "string" && job.name ? job.name : "Routine",
            at: job.next_run_at,
            ms,
          }
        }
      }
    } catch {
      // Ignore unreadable jobs.json.
    }
  }
  return soonest ? { name: soonest.name, at: soonest.at } : null
}

export async function collectStatus(options: {
  home: string
  userHome?: string
  port: number
  /** The address the service binds; its wildcard is probed at loopback. */
  host?: string
  store?: HostStore
  detectAgents?: () => Promise<DetectedAgent[]>
  fetchFn?: typeof fetch
  env?: NodeJS.ProcessEnv
}): Promise<StatusReport> {
  const userHome = options.userHome ?? os.homedir()
  const env = options.env ?? process.env
  const store = options.store ?? (await HostStore.open(options.home))
  const config = await store.readConfig()
  const profiles =
    config && config.profiles.length > 0 ? config.profiles.map((p) => p.name) : ["default"]

  const fetchFn = options.fetchFn ?? fetch
  const host = options.host ?? DEFAULT_BIND_HOST
  let serviceHealthy = false
  try {
    const res = await fetchFn(`http://${urlHost(probeHost(host))}:${options.port}/health`, {
      signal: AbortSignal.timeout(2000),
    })
    serviceHealthy = res.ok
  } catch {
    serviceHealthy = false
  }

  const detected = await (options.detectAgents ?? detectInstalledAgents)()
  const agents: StatusAgent[] = detected.map((a) => ({
    kind: a.kind,
    version: a.version,
    config: describeAgentConfig(a.kind, userHome, env),
  }))

  const liveRuns = await countLiveRuns(options.home, profiles)
  const nextRoutine = await findNextRoutine(options.home, profiles)

  return {
    hostUrl: config?.url ?? null,
    serviceHealthy,
    port: options.port,
    host,
    agents,
    liveRuns,
    nextRoutine,
  }
}

export function formatStatus(report: StatusReport): string {
  const lines = [
    `Host URL: ${report.hostUrl ?? "not linked (run 'gots link')"}`,
    `Service: ${report.serviceHealthy ? "running (healthy)" : "stopped"} on ${urlHost(report.host)}:${report.port}`,
    `Agents:`,
  ]
  if (report.agents.length === 0) {
    lines.push("  none detected")
  } else {
    for (const agent of report.agents) {
      lines.push(`  ${agent.kind}: ${agent.version ?? "unknown version"}; ${agent.config}`)
    }
  }
  lines.push(`Live runs: ${report.liveRuns}`)
  lines.push(
    report.nextRoutine
      ? `Next routine: ${report.nextRoutine.name} at ${report.nextRoutine.at}`
      : "Next routine: none scheduled",
  )
  return `${lines.join("\n")}\n`
}
