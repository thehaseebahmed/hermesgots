#!/usr/bin/env node
import readline from "node:readline/promises"
import { fileURLToPath } from "node:url"
import { ClaudeAgent } from "./agents/claude.ts"
import { serveMcp } from "./a2a/mcp.ts"
import { a2aProfile, mintPeerToken, readA2a, writeA2a } from "./a2a/store.ts"
import { FakeAgent } from "./agents/fake.ts"
import type { Agent } from "./agents/types.ts"
import { startServer } from "./api/serve.ts"
import { formatDoctor, runDoctor } from "./diagnostics/doctor.ts"
import { followAccess, formatAccessEntry, readRecentAccess } from "./diagnostics/logs.ts"
import { collectStatus, formatStatus } from "./diagnostics/status.ts"
import { detectInstalledAgents } from "./link/agents.ts"
import { linkJson, resolveLinkUrl, rotateKeys, runLink, type RunLinkResult } from "./link/link.ts"
import { isLoopbackHost, probeHost, resolveBindHost, statusHost, urlHost } from "./model/bind.ts"
import { displayNameTooLong } from "./model/names.ts"
import { SYSTEM_CLOCK } from "./model/runs.ts"
import { MAX_DISPLAY_NAME_LENGTH, type AgentKind } from "./model/types.ts"
import { addProject, ProjectStore, removeProject } from "./projects/store.ts"
import { installedBindHost, runServiceCommand, type ServiceAction } from "./service/manager.ts"
import { runUpdate } from "./update/update.ts"
import { versionReport } from "./version/version.ts"
import { HostStore } from "./store/host-store.ts"
import { accessLogPath, defaultGotsHome } from "./store/paths.ts"

const HELP = `Usage: gots <command> [options]

Commands:
  link [--url URL] [--origin URL]... [--default claude|codex] [--name [profile=]name]... [--yes] [--json]
      Find installed agents, generate keys, save host config, and print a link + QR code
      (--name: what the app calls a bot, once per profile or bare for the default bot; --json: one
      JSON line with the address, key, link and profiles, for a program).
  serve [--port 8765]
      Run the HTTP service in the foreground. GOTS_SERVE_HOST names the address to bind
      (0.0.0.0 for every interface, 192.168.1.5 for one); 127.0.0.1 unless it is set.
  service <install|uninstall|start|stop|status> [--port 8765]
      Manage the user background service (systemd on Linux, launchd on macOS).
  project add <path> [more-paths...] [--name NAME] [--description DESC]
      Register a local folder or multi-repo project.
  project list
      List registered local projects.
  project remove <id>
      Unregister a project without deleting files on disk.
  a2a token [--profile NAME]
      Mint the peer token this profile's A2A door answers (printed once).
  a2a use <project> [--profile NAME]
      Name the project an incoming A2A task runs in.
  a2a show [--profile NAME] [--port 8765]
      Print the card and RPC addresses, the project and the peers, never the token.
  a2a peer add <name> <url> [--token TOKEN] [--profile NAME]
      Let this profile's agent call another A2A agent.
  status [--port 8765]
      Show host URL, service health, agents, live runs, and next routine.
  doctor [--port 8765]
      Check Node, agent versions, sign-in, git, permissions, health, and HTTPS.
  logs [--lines 50] [--no-follow]
      Show the service's recent requests (method, status, time, path), then follow new ones.
  key rotate
      Replace all profile API keys. Linked devices must link again.
  update [--from npm|github] [--ref REF] [--force]
      Install the latest gots (from GitHub until it is on npm) and restart the service.

Options:
  --version, -v
      Print the version and its commit, when it was built, and where it was installed from.
`

function flagValues(args: string[], flag: string): string[] {
  const values: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && args[i + 1] !== undefined) {
      values.push(args[i + 1])
      i++
    }
  }
  return values
}

function firstFlag(args: string[], flag: string): string | undefined {
  return flagValues(args, flag)[0]
}

async function cmdLogs(args: string[]): Promise<number> {
  const linesRaw = firstFlag(args, "--lines") ?? "50"
  const lines = Number(linesRaw)
  if (!Number.isInteger(lines) || lines < 0) {
    process.stderr.write(`Error: invalid --lines ${linesRaw}\n`)
    return 2
  }
  const file = accessLogPath(defaultGotsHome())
  const recent = await readRecentAccess(file, lines)
  for (const entry of recent) process.stdout.write(`${formatAccessEntry(entry)}\n`)
  if (args.includes("--no-follow")) {
    if (recent.length === 0) process.stderr.write("No requests logged yet.\n")
    return 0
  }
  process.stderr.write("Following new requests. Press Ctrl+C to stop.\n")
  const stop = new AbortController()
  process.once("SIGINT", () => stop.abort())
  process.once("SIGTERM", () => stop.abort())
  await followAccess(
    file,
    (entry) => {
      process.stdout.write(`${formatAccessEntry(entry)}\n`)
    },
    { signal: stop.signal },
  )
  return 0
}

async function promptLine(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await rl.question(question)).trim()
  } finally {
    rl.close()
  }
}

async function cmdLink(args: string[]): Promise<number> {
  const home = defaultGotsHome()
  const assumeYes = args.includes("--yes") || args.includes("-y")
  const defaultRaw = firstFlag(args, "--default")
  if (defaultRaw && defaultRaw !== "claude" && defaultRaw !== "codex") {
    process.stderr.write("Error: --default must be 'claude' or 'codex'.\n")
    return 2
  }
  const nameFlags = flagValues(args, "--name")
  const names: Record<string, string> = {}
  for (const raw of nameFlags) {
    const at = raw.indexOf("=")
    const whose = (at === -1 ? "default" : raw.slice(0, at)).trim()
    const value = (at === -1 ? raw : raw.slice(at + 1)).trim()
    if (!whose || !value || displayNameTooLong(value)) {
      process.stderr.write(
        `Error: --name takes [profile=]name, with a name of 1-${MAX_DISPLAY_NAME_LENGTH} characters.\n`,
      )
      return 2
    }
    names[whose] = value
  }

  let url: string
  try {
    url = await resolveLinkUrl({
      explicitUrl: firstFlag(args, "--url"),
      assumeYes,
      isTTY: Boolean(process.stdin.isTTY),
      prompt: promptLine,
    })
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
    return 2
  }

  let result: RunLinkResult
  try {
    result = await runLink({
      home,
      url,
      origins: flagValues(args, "--origin"),
      defaultAgent: defaultRaw as AgentKind | undefined,
      ...(Object.keys(names).length > 0 ? { names } : {}),
    })
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
    return 2
  }

  if (args.includes("--json")) {
    process.stdout.write(`${linkJson(result)}\n`)
    return 0
  }

  process.stdout.write(`Host URL: ${result.config.url}\n`)
  process.stdout.write(
    `Profiles: ${result.profiles.map((p) => `${p.name} (${p.agent}${p.displayName ? `, ${p.displayName}` : ""})`).join(", ")}\n`,
  )
  process.stdout.write(`\nOpen this link in Gots:\n${result.deepLink}\n\n`)
  process.stdout.write(`${result.qr}\n`)
  process.stdout.write(`${result.warning}\n`)
  if (result.httpNotice) {
    process.stdout.write(`Note: ${result.httpNotice}\n`)
  }
  return 0
}

// The one address `serve`, `status`, `doctor` and `a2a show` all read, refused once here so every
// command says the same thing about a value it cannot use.
function serveHost(): string | null {
  try {
    return resolveBindHost(process.env)
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
    return null
  }
}

async function cmdServe(args: string[]): Promise<number> {
  const home = defaultGotsHome()
  const hostname = serveHost()
  if (hostname === null) return 2
  const portRaw = firstFlag(args, "--port") ?? "8765"
  const port = Number(portRaw)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`Error: invalid port ${portRaw}\n`)
    return 2
  }
  const store = await HostStore.open(home)
  const agents: Partial<Record<"claude" | "codex", Agent>> = {}
  if (process.env.GOTS_FAKE_AGENTS === "1") {
    const fake = new FakeAgent()
    agents.claude = fake
    agents.codex = fake
  } else {
    const detected = await detectInstalledAgents()
    const detectedClaude = detected.find((a) => a.kind === "claude")
    agents.claude = new ClaudeAgent({
      executablePath: detectedClaude?.path ?? "claude",
    })
  }
  const server = await startServer({ store, port, agents, hostname })
  process.stdout.write(`gots listening on http://${urlHost(server.hostname)}:${server.port}\n`)
  if (!isLoopbackHost(server.hostname)) {
    process.stdout.write(
      `Warning: GOTS_SERVE_HOST=${server.hostname} answers beyond this machine: every route but the ` +
        "health check and the A2A agent card still asks for a profile's bearer key, and a Host name " +
        "that is neither loopback, this machine's own address nor the linked address is refused, but " +
        "anything that can reach it can try.\n",
    )
  }

  await new Promise<void>((resolve) => {
    const shutdown = () => {
      void server.close().finally(() => resolve())
    }
    process.once("SIGTERM", shutdown)
    process.once("SIGINT", shutdown)
  })
  return 0
}

function positionalArgs(args: string[], flagsWithValue: Set<string>): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (flagsWithValue.has(arg)) {
      i++
      continue
    }
    if (arg.startsWith("-")) continue
    out.push(arg)
  }
  return out
}

async function cmdProject(args: string[]): Promise<number> {
  const [sub, ...rest] = args
  const home = defaultGotsHome()
  const store = await HostStore.open(home)
  const config = await store.readConfig()
  const profiles =
    config && config.profiles.length > 0 ? config.profiles.map((p) => p.name) : ["default"]

  if (sub === "add") {
    const paths = positionalArgs(rest, new Set(["--name", "--description"]))
    if (paths.length === 0) {
      process.stderr.write(
        "Usage: gots project add <path> [more-paths...] [--name NAME] [--description DESC]\n",
      )
      return 2
    }
    const created = await addProject(home, {
      paths,
      name: firstFlag(rest, "--name"),
      description: firstFlag(rest, "--description"),
    })
    process.stdout.write(`Added project ${created.name} (${created.id})\n`)
    for (const folder of created.folders) {
      process.stdout.write(`  ${folder.path}\n`)
    }
    return 0
  }

  if (sub === "list") {
    const ps = new ProjectStore(home, SYSTEM_CLOCK)
    const { projects } = await ps.listProjects(profiles[0])
    if (projects.length === 0) {
      process.stdout.write("No projects registered.\n")
      return 0
    }
    for (const p of projects) {
      const tag = p.archived ? " [archived]" : ""
      process.stdout.write(`${p.id}  ${p.name}${tag}\n`)
      for (const f of p.folders) {
        process.stdout.write(`  ${f.path}${f.repo ? ` (${f.repo})` : ""}\n`)
      }
    }
    return 0
  }

  if (sub === "remove") {
    const id = rest[0]
    if (!id) {
      process.stderr.write("Usage: gots project remove <id>\n")
      return 2
    }
    const removed = await removeProject(home, id)
    if (!removed) {
      process.stderr.write(`Project not found: ${id}\n`)
      return 1
    }
    process.stdout.write(`Removed project ${id}. Files on disk were left untouched.\n`)
    return 0
  }

  process.stderr.write("Usage: gots project <add|list|remove> ...\n")
  return 2
}

function parsePort(args: string[]): number | null {
  const portRaw = firstFlag(args, "--port") ?? "8765"
  const port = Number(portRaw)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`Error: invalid port ${portRaw}\n`)
    return null
  }
  return port
}

const SERVICE_ACTIONS = new Set<ServiceAction>(["install", "uninstall", "start", "stop", "status"])

async function cmdService(args: string[]): Promise<number> {
  const action = args[0] as ServiceAction | undefined
  if (!action || !SERVICE_ACTIONS.has(action)) {
    process.stderr.write(
      "Usage: gots service <install|uninstall|start|stop|status> [--port 8765]\n",
    )
    return 2
  }
  const port = parsePort(args.slice(1))
  if (port === null) return 2
  const entryPath = fileURLToPath(import.meta.url)
  const result = await runServiceCommand(action, {
    home: defaultGotsHome(),
    port,
    entryPath,
  })
  const stream = result.ok ? process.stdout : process.stderr
  stream.write(`${result.message}\n`)
  return result.ok ? 0 : 1
}

// `status` and `doctor` ask the service where the service is: the variable this shell holds, else the
// bind the installed unit carries, so a host installed to answer beyond loopback is not reported
// stopped from a shell that names nothing.
async function askableHost(): Promise<string | null> {
  try {
    return statusHost(process.env, await installedBindHost({}))
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
    return null
  }
}

async function cmdStatus(args: string[]): Promise<number> {
  const port = parsePort(args)
  if (port === null) return 2
  const host = await askableHost()
  if (host === null) return 2
  const report = await collectStatus({ home: defaultGotsHome(), port, host })
  process.stdout.write(formatStatus(report))
  return 0
}

async function cmdDoctor(args: string[]): Promise<number> {
  const port = parsePort(args)
  if (port === null) return 2
  const host = await askableHost()
  if (host === null) return 2
  const report = await runDoctor({ home: defaultGotsHome(), port, host })
  process.stdout.write(formatDoctor(report))
  return report.ok ? 0 : 1
}

async function cmdUpdate(args: string[]): Promise<number> {
  const from = firstFlag(args, "--from")
  if (from !== undefined && from !== "npm" && from !== "github") {
    process.stderr.write("Usage: gots update [--from npm|github] [--ref REF] [--force]\n")
    return 2
  }
  const result = await runUpdate({
    entryPath: fileURLToPath(import.meta.url),
    from,
    ref: firstFlag(args, "--ref"),
    force: args.includes("--force"),
    log: (line) => process.stdout.write(`${line}\n`),
  })
  const stream = result.ok ? process.stdout : process.stderr
  stream.write(`${result.message}\n`)
  return result.ok ? 0 : 1
}

async function cmdKey(args: string[]): Promise<number> {
  if (args[0] !== "rotate") {
    process.stderr.write("Usage: gots key rotate\n")
    return 2
  }
  const home = defaultGotsHome()
  const keys = await rotateKeys(home)
  process.stdout.write(
    `Rotated keys for: ${Object.keys(keys).join(", ")}. Devices must link again.\n`,
  )
  return 0
}

const A2A_FLAGS = new Set(["--profile", "--port", "--token"])

async function cmdA2a(args: string[]): Promise<number> {
  const [sub, ...rest] = args
  const home = defaultGotsHome()
  const store = await HostStore.open(home)
  const config = await store.readConfig()
  const names =
    config && config.profiles.length > 0 ? config.profiles.map((p) => p.name) : ["default"]
  const wanted = firstFlag(rest, "--profile") ?? names[0]
  if (!names.includes(wanted)) {
    process.stderr.write(`No profile named ${wanted}. This host serves: ${names.join(", ")}.\n`)
    return 1
  }
  const portRaw = firstFlag(rest, "--port") ?? "8765"
  const port = Number(portRaw)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    process.stderr.write(`Error: invalid port ${portRaw}\n`)
    return 2
  }

  if (sub === "token") {
    const token = mintPeerToken()
    await writeA2a(home, (file) => {
      const held = a2aProfile(file, wanted)
      file.profiles[wanted] = { ...held, token, tokenCreatedAt: Date.now() }
    })
    process.stdout.write(`Peer token for ${wanted}:\n${token}\n\n`)
    process.stdout.write(
      "This prints once. A Hermes instance on this machine takes it as its a2a_agents token.\n",
    )
    return 0
  }

  if (sub === "use") {
    const [project] = positionalArgs(rest, A2A_FLAGS)
    if (!project) {
      process.stderr.write("Usage: gots a2a use <project> [--profile NAME]\n")
      return 2
    }
    const projects = new ProjectStore(home, SYSTEM_CLOCK)
    const found = await projects.resolveProject(wanted, project)
    await writeA2a(home, (file) => {
      const held = a2aProfile(file, wanted)
      file.profiles[wanted] = { ...held, projectId: found.id }
    })
    process.stdout.write(`A2A tasks for ${wanted} run in ${found.name} (${found.id}).\n`)
    for (const folder of found.folders) process.stdout.write(`  ${folder.path}\n`)
    return 0
  }

  if (sub === "peer") {
    const [action, name, url] = positionalArgs(rest, A2A_FLAGS)
    if (action !== "add" || !name || !url) {
      process.stderr.write(
        "Usage: gots a2a peer add <name> <url> [--token TOKEN] [--profile NAME]\n",
      )
      return 2
    }
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      process.stderr.write(`Error: ${url} is not a URL.\n`)
      return 2
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      process.stderr.write("Error: a peer's url is http or https.\n")
      return 2
    }
    await writeA2a(home, (file) => {
      const held = a2aProfile(file, wanted)
      file.profiles[wanted] = {
        ...held,
        peers: {
          ...held.peers,
          [name]: {
            url: parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname),
            token: firstFlag(rest, "--token") ?? null,
            addedAt: Date.now(),
          },
        },
      }
    })
    process.stdout.write(`Peers of ${wanted}: ${name} at ${parsed.origin}${parsed.pathname}\n`)
    return 0
  }

  if (sub === "mcp") {
    // The agent is started with this: tools on stdin and stdout, and nothing else on stdout.
    serveMcp({ home, profile: wanted })
    return new Promise<number>(() => {
      process.stdin.on("end", () => process.exit(0))
    })
  }

  if (sub === "show") {
    const file = await readA2a(home)
    const held = a2aProfile(file, wanted)
    const bound = serveHost()
    if (bound === null) return 2
    const base = `http://${urlHost(probeHost(bound))}:${port}`
    process.stdout.write(`Profile ${wanted}\n`)
    process.stdout.write(`  card       ${base}/p/${wanted}/.well-known/agent-card.json\n`)
    if (wanted === names[0]) {
      process.stdout.write(`  card       ${base}/.well-known/agent-card.json\n`)
    }
    process.stdout.write(`  rpc        ${base}/p/${wanted}/a2a\n`)
    if (!held.token) {
      process.stderr.write("  token      none: run `gots a2a token` to open the door.\n")
      return 1
    }
    const project = held.projectId
      ? (await new ProjectStore(home, SYSTEM_CLOCK).listProjects(wanted)).projects.find(
          (p) => p.id === held.projectId,
        )
      : undefined
    process.stdout.write(`  token      set (gots a2a token replaced it last)\n`)
    process.stdout.write(
      project
        ? `  project    ${project.name} (${project.id})\n`
        : "  project    none: run `gots a2a use <project>` to name where tasks run.\n",
    )
    const peers = Object.entries(held.peers)
    process.stdout.write(
      peers.length === 0
        ? "  peers      none\n"
        : `  peers      ${peers.map(([name, peer]) => `${name} ${peer.url}`).join(", ")}\n`,
    )
    return 0
  }

  process.stderr.write("Usage: gots a2a <token|use|show|peer|mcp> ...\n")
  return 2
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)
  if (!command || command === "--help" || command === "-h") {
    process.stdout.write(HELP)
    return
  }
  if (command === "--version" || command === "-v") {
    process.stdout.write(versionReport(fileURLToPath(import.meta.url)))
    return
  }
  if (command === "link") {
    process.exitCode = await cmdLink(rest)
    return
  }
  if (command === "serve") {
    process.exitCode = await cmdServe(rest)
    return
  }
  if (command === "service") {
    process.exitCode = await cmdService(rest)
    return
  }
  if (command === "project") {
    process.exitCode = await cmdProject(rest)
    return
  }
  if (command === "status") {
    process.exitCode = await cmdStatus(rest)
    return
  }
  if (command === "doctor") {
    process.exitCode = await cmdDoctor(rest)
    return
  }
  if (command === "key") {
    process.exitCode = await cmdKey(rest)
    return
  }
  if (command === "update") {
    process.exitCode = await cmdUpdate(rest)
    return
  }
  if (command === "logs") {
    process.exitCode = await cmdLogs(rest)
    return
  }
  if (command === "a2a") {
    process.exitCode = await cmdA2a(rest)
    return
  }
  process.stderr.write(`Unknown command: ${command}\n\n${HELP}`)
  process.exitCode = 2
}

void main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
