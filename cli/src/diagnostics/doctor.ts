import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { detectInstalledAgents } from "../link/agents.ts"
import { DEFAULT_BIND_HOST, probeHost, urlHost } from "../model/bind.ts"
import type { DetectedAgent } from "../model/types.ts"
import { findVoiceEngine } from "../speech/tts.ts"
import { HostStore } from "../store/host-store.ts"
import { configPath, keysPath } from "../store/paths.ts"

const execFileAsync = promisify(execFile)

// The Claude Code version @anthropic-ai/claude-agent-sdk 0.3.358 declares.
export const TESTED_CLAUDE_VERSION = "2.1.358"
const MIN_NODE_MAJOR = 22
const MIN_NODE_MINOR = 12

export type CheckLevel = "ok" | "warn" | "fail"

export interface DoctorCheck {
  name: string
  level: CheckLevel
  detail: string
}

export interface DoctorReport {
  ok: boolean
  checks: DoctorCheck[]
}

function parseNodeVersion(raw: string): { major: number; minor: number } | null {
  const match = /^v?(\d+)\.(\d+)/.exec(raw.trim())
  if (!match) return null
  return { major: Number(match[1]), minor: Number(match[2]) }
}

async function defaultCheckGit(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", ["--version"], { timeout: 5000 })
    return String(stdout).trim() || null
  } catch {
    return null
  }
}

async function modeOf(target: string): Promise<number | null> {
  try {
    const info = await stat(target)
    return info.mode & 0o777
  } catch {
    return null
  }
}

function isPrivateFile(mode: number): boolean {
  return (mode & 0o077) === 0
}

function isPrivateDir(mode: number): boolean {
  return (mode & 0o077) === 0
}

// A config or credentials file shows Claude has been set up here, not that its sign-in is valid.
export function describeClaudeConfig(
  userHome: string,
  env: NodeJS.ProcessEnv,
): { found: boolean; detail: string } {
  if (env.ANTHROPIC_API_KEY?.trim()) return { found: true, detail: "ANTHROPIC_API_KEY is set" }
  if (existsSync(path.join(userHome, ".claude", ".credentials.json"))) {
    return { found: true, detail: "Claude credentials file found (~/.claude/.credentials.json)" }
  }
  if (existsSync(path.join(userHome, ".claude.json"))) {
    return { found: true, detail: "Claude config found (~/.claude.json)" }
  }
  return { found: false, detail: "No Claude config found; run `claude` once to sign in" }
}

function claudeConfigCheck(userHome: string, env: NodeJS.ProcessEnv): DoctorCheck {
  const config = describeClaudeConfig(userHome, env)
  return {
    name: "claude_config",
    level: config.found ? "ok" : "warn",
    detail: `${config.detail}.`,
  }
}

export async function runDoctor(options: {
  home: string
  userHome?: string
  port: number
  /** The address the service binds; its wildcard is probed at loopback. */
  host?: string
  nodeVersion?: string
  detectAgents?: () => Promise<DetectedAgent[]>
  checkGit?: () => Promise<string | null>
  fetchFn?: typeof fetch
  env?: NodeJS.ProcessEnv
}): Promise<DoctorReport> {
  const checks: DoctorCheck[] = []
  const userHome = options.userHome ?? os.homedir()
  const env = options.env ?? process.env
  const fetchFn = options.fetchFn ?? fetch

  // Node version
  const nodeRaw = options.nodeVersion ?? process.versions.node
  const parsedNode = parseNodeVersion(nodeRaw)
  if (
    parsedNode &&
    (parsedNode.major > MIN_NODE_MAJOR ||
      (parsedNode.major === MIN_NODE_MAJOR && parsedNode.minor >= MIN_NODE_MINOR))
  ) {
    checks.push({ name: "node", level: "ok", detail: `Node ${nodeRaw}` })
  } else {
    checks.push({
      name: "node",
      level: "fail",
      detail: `Node ${nodeRaw} is below required >=${MIN_NODE_MAJOR}.${MIN_NODE_MINOR}.0`,
    })
  }

  // Agents & tested Claude version
  const agents = await (options.detectAgents ?? detectInstalledAgents)()
  const claude = agents.find((a) => a.kind === "claude")
  if (!claude) {
    checks.push({
      name: "agents",
      level: "warn",
      detail: "Claude Code ('claude') was not found on PATH.",
    })
  } else {
    checks.push({
      name: "agents",
      level: "ok",
      detail: `claude found at ${claude.path} (${claude.version ?? "unknown version"})`,
    })
    const verMatch = /(\d+\.\d+\.\d+)/.exec(claude.version ?? "")
    const ver = verMatch?.[1]
    if (ver && ver !== TESTED_CLAUDE_VERSION) {
      checks.push({
        name: "claude_version",
        level: "warn",
        detail: `claude ${ver} differs from tested pairing ${TESTED_CLAUDE_VERSION}.`,
      })
    } else if (ver === TESTED_CLAUDE_VERSION) {
      checks.push({
        name: "claude_version",
        level: "ok",
        detail: `claude ${ver} matches tested pairing.`,
      })
    }

    checks.push(claudeConfigCheck(userHome, env))
  }

  // Git
  const gitVer = await (options.checkGit ?? defaultCheckGit)()
  checks.push(
    gitVer
      ? { name: "git", level: "ok", detail: gitVer }
      : { name: "git", level: "fail", detail: "git was not found on PATH." },
  )

  // Voice
  const voice = findVoiceEngine({ env })
  checks.push(
    voice
      ? { name: "tts", level: "ok", detail: `${voice.name} found at ${voice.path}.` }
      : {
          name: "tts",
          level: "warn",
          detail: "No voice tool found on PATH (install say, espeak-ng or espeak).",
        },
  )

  // File permissions
  const permIssues: string[] = []
  const homeMode = await modeOf(options.home)
  if (homeMode !== null && !isPrivateDir(homeMode)) {
    permIssues.push(`${options.home} is 0${homeMode.toString(8)} (expected 0700)`)
  }
  for (const file of [configPath(options.home), keysPath(options.home)]) {
    const mode = await modeOf(file)
    if (mode !== null && !isPrivateFile(mode)) {
      permIssues.push(`${file} is 0${mode.toString(8)} (expected 0600)`)
    }
  }
  checks.push(
    permIssues.length === 0
      ? { name: "permissions", level: "ok", detail: "Data directory and secret files are private." }
      : { name: "permissions", level: "fail", detail: permIssues.join("; ") },
  )

  // Local service health, asked at the address the service binds (a wildcard at loopback).
  const localHealth = `http://${urlHost(probeHost(options.host ?? DEFAULT_BIND_HOST))}:${options.port}/health`
  try {
    const res = await fetchFn(localHealth, {
      signal: AbortSignal.timeout(3000),
    })
    checks.push(
      res.ok
        ? {
            name: "local_health",
            level: "ok",
            detail: `${localHealth} returned ${res.status}`,
          }
        : {
            name: "local_health",
            level: "warn",
            detail: `${localHealth} returned ${res.status}`,
          },
    )
  } catch {
    checks.push({
      name: "local_health",
      level: "warn",
      detail: `Nothing answered on ${localHealth} (run 'gots serve' or 'gots service install').`,
    })
  }

  // Public HTTPS reachability
  const store = await HostStore.open(options.home)
  const config = await store.readConfig()
  if (!config?.url) {
    checks.push({
      name: "https_reachability",
      level: "warn",
      detail: "Host is not linked yet (run 'gots link').",
    })
  } else {
    const url = new URL(config.url)
    const isLoopback =
      url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1"
    if (url.protocol !== "https:" && !isLoopback) {
      checks.push({
        name: "https_reachability",
        level: "warn",
        detail: `${config.url} uses plain HTTP; put Tailscale Serve or Caddy in front for HTTPS.`,
      })
    }
    try {
      const res = await fetchFn(`${config.url.replace(/\/+$/, "")}/health`, {
        signal: AbortSignal.timeout(5000),
      })
      checks.push(
        res.ok
          ? {
              name: "https_reachability",
              level: "ok",
              detail: `${config.url}/health returned ${res.status}`,
            }
          : {
              name: "https_reachability",
              level: "warn",
              detail: `${config.url}/health returned ${res.status}`,
            },
      )
    } catch {
      checks.push({
        name: "https_reachability",
        level: "warn",
        detail: `${config.url}/health could not be reached from this machine.`,
      })
    }
  }

  return { ok: checks.every((c) => c.level !== "fail"), checks }
}

export function formatDoctor(report: DoctorReport): string {
  const lines = report.checks.map((c) => `[${c.level.toUpperCase()}] ${c.name}: ${c.detail}`)
  lines.push(report.ok ? "All required checks passed." : "One or more required checks failed.")
  return `${lines.join("\n")}\n`
}
