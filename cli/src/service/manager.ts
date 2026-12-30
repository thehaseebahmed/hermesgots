import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { isLoopbackHost, resolveBindHost } from "../model/bind.ts"

const execFileAsync = promisify(execFile)

export type ServiceAction = "install" | "uninstall" | "start" | "stop" | "status"

export type ServiceExec = (
  command: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>

export interface ServiceOptions {
  platform?: NodeJS.Platform
  userHome?: string
  home: string
  port: number
  nodePath?: string
  entryPath: string
  user?: string
  // The installing shell's PATH, saved into the service so it finds `claude` and `git`.
  envPath?: string
  // The installing shell's GOTS_SERVE_HOST, saved so the service binds where the user pointed it.
  bindHost?: string
  uid?: number
  exec?: ServiceExec
}

export interface ServiceResult {
  ok: boolean
  message: string
}

export const SYSTEMD_UNIT_NAME = "gots.service"
export const LAUNCHD_LABEL = "dev.hermesgots.cli"

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

function systemdQuote(value: string): string {
  const escaped = value.replace(/%/g, "%%").replace(/\$/g, "$$$$")
  if (/[\s"'\\]/.test(escaped)) {
    return `"${escaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
  }
  return escaped
}

// Environment= quotes the whole assignment and expands % specifiers but not $.
function systemdEnvironment(name: string, value: string): string {
  const assignment = `${name}=${value}`.replace(/%/g, "%%")
  if (/[\s"'\\]/.test(assignment)) {
    return `Environment="${assignment.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
  }
  return `Environment=${assignment}`
}

// What a unit or plist says the service binds, so `status` can find a service this shell's environment
// never heard of. Absent means loopback, which writes no line at all.
export async function installedBindHost(options: {
  platform?: NodeJS.Platform
  userHome?: string
}): Promise<string | undefined> {
  const platform = options.platform ?? process.platform
  const userHome = options.userHome ?? os.homedir()
  const target =
    platform === "darwin"
      ? path.join(userHome, "Library", "LaunchAgents", `${LAUNCHD_LABEL}.plist`)
      : platform === "linux"
        ? path.join(userHome, ".config", "systemd", "user", SYSTEMD_UNIT_NAME)
        : null
  if (!target) return undefined
  let text: string
  try {
    text = await readFile(target, "utf8")
  } catch {
    return undefined
  }
  const found =
    // systemd: `Environment=GOTS_SERVE_HOST=0.0.0.0`, quoted only if it ever needed to be.
    /^Environment="?GOTS_SERVE_HOST=([^"\n]+)"?$/m.exec(text)?.[1] ??
    // launchd: the key and its string, in either order of whitespace.
    /<key>GOTS_SERVE_HOST<\/key>\s*<string>([^<]+)<\/string>/.exec(text)?.[1]
  return found?.trim() || undefined
}

// A widened bind is worth carrying into the unit; loopback is what an absent variable already means.
function widenBind(bindHost: string | undefined): string | undefined {
  const host = bindHost?.trim()
  if (!host || isLoopbackHost(host)) return undefined
  return host
}

export function renderSystemdUnit(params: {
  nodePath: string
  entryPath: string
  port: number
  home: string
  envPath?: string
  bindHost?: string
}): string {
  const environment = [systemdEnvironment("GOTS_HOME", params.home)]
  const bindHost = widenBind(params.bindHost)
  if (bindHost) environment.push(systemdEnvironment("GOTS_SERVE_HOST", bindHost))
  if (params.envPath) environment.push(systemdEnvironment("PATH", params.envPath))
  return `[Unit]
Description=Gots CLI local agent host
After=network.target

[Service]
Type=simple
ExecStart=${systemdQuote(params.nodePath)} ${systemdQuote(params.entryPath)} serve --port ${params.port}
${environment.join("\n")}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
`
}

export function renderLaunchdPlist(params: {
  nodePath: string
  entryPath: string
  port: number
  home: string
  logDir: string
  envPath?: string
  bindHost?: string
}): string {
  const stdoutLog = path.join(params.logDir, "service.out.log")
  const stderrLog = path.join(params.logDir, "service.err.log")
  const pathEntry = params.envPath
    ? `
    <key>PATH</key>
    <string>${xmlEscape(params.envPath)}</string>`
    : ""
  const bindHost = widenBind(params.bindHost)
  const bindEntry = bindHost
    ? `
    <key>GOTS_SERVE_HOST</key>
    <string>${xmlEscape(bindHost)}</string>`
    : ""
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LAUNCHD_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(params.nodePath)}</string>
    <string>${xmlEscape(params.entryPath)}</string>
    <string>serve</string>
    <string>--port</string>
    <string>${params.port}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>GOTS_HOME</key>
    <string>${xmlEscape(params.home)}</string>${bindEntry}${pathEntry}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xmlEscape(stdoutLog)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(stderrLog)}</string>
</dict>
</plist>
`
}

async function defaultExec(command: string, args: string[]) {
  const { stdout, stderr } = await execFileAsync(command, args, { timeout: 15_000 })
  return { stdout: String(stdout ?? ""), stderr: String(stderr ?? "") }
}

async function succeeds(exec: ServiceExec, command: string, args: string[]): Promise<boolean> {
  try {
    await exec(command, args)
    return true
  } catch {
    return false
  }
}

function failureOutput(err: unknown): string {
  const out = (err as { stdout?: unknown } | null)?.stdout
  return typeof out === "string" ? out.trim() : ""
}

function isMissingCommand(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === "ENOENT"
}

function currentUsername(): string {
  try {
    return os.userInfo().username
  } catch {
    return "$USER"
  }
}

function npxCacheNote(entryPath: string): string | null {
  if (!entryPath.includes(`${path.sep}_npx${path.sep}`)) return null
  return (
    "Warning: this service points inside npm's _npx cache, which can be cleared. " +
    "For a permanent binary path, run: npm install -g https://github.com/thehaseebahmed/hermesgots (or @hermesgots/cli)"
  )
}

export async function runServiceCommand(
  action: ServiceAction,
  options: ServiceOptions,
): Promise<ServiceResult> {
  const platform = options.platform ?? process.platform
  const userHome = options.userHome ?? os.homedir()
  const nodePath = options.nodePath ?? process.execPath
  const envPath = "envPath" in options ? options.envPath : process.env.PATH
  const bindHost = "bindHost" in options ? options.bindHost : process.env.GOTS_SERVE_HOST
  const exec = options.exec ?? defaultExec
  // A unit carrying a value `serve` refuses is a service that never starts, so the install refuses
  // it first, with the sentence `serve` would have printed at boot.
  if (action === "install" && bindHost?.trim()) {
    try {
      resolveBindHost({ GOTS_SERVE_HOST: bindHost })
    } catch (err) {
      return { ok: false, message: `Not installed: ${(err as Error).message}` }
    }
  }
  const npxNote = npxCacheNote(options.entryPath)

  if (platform === "linux") {
    const unitDir = path.join(userHome, ".config", "systemd", "user")
    const unitPath = path.join(unitDir, SYSTEMD_UNIT_NAME)
    const user = options.user ?? currentUsername()

    if (action === "install") {
      await mkdir(unitDir, { recursive: true })
      const content = renderSystemdUnit({
        nodePath,
        entryPath: options.entryPath,
        port: options.port,
        home: options.home,
        envPath,
        bindHost,
      })
      await writeFile(unitPath, content, { mode: 0o644 })
      await exec("systemctl", ["--user", "daemon-reload"])
      await exec("systemctl", ["--user", "enable", SYSTEMD_UNIT_NAME])
      // `enable --now` leaves a running service on its old unit; restart applies a reinstall.
      await exec("systemctl", ["--user", "restart", SYSTEMD_UNIT_NAME])
      // Never enable lingering silently; explain how the user can opt in.
      const lines = [
        `Installed and started ${unitPath}.`,
        `Note: systemd user services stop on logout unless lingering is enabled.`,
        `To keep Gots running when logged out, run: sudo loginctl enable-linger ${user}`,
      ]
      if (npxNote) lines.push(npxNote)
      return {
        ok: true,
        message: lines.join("\n"),
      }
    }
    if (action === "uninstall") {
      try {
        await exec("systemctl", ["--user", "disable", "--now", SYSTEMD_UNIT_NAME])
      } catch {
        // Unit may already be stopped or disabled.
      }
      if (existsSync(unitPath)) {
        await unlink(unitPath)
      }
      await exec("systemctl", ["--user", "daemon-reload"])
      return { ok: true, message: `Removed ${unitPath}.` }
    }
    if (action === "start") {
      await exec("systemctl", ["--user", "start", SYSTEMD_UNIT_NAME])
      return { ok: true, message: `Started ${SYSTEMD_UNIT_NAME}.` }
    }
    if (action === "stop") {
      await exec("systemctl", ["--user", "stop", SYSTEMD_UNIT_NAME])
      return { ok: true, message: `Stopped ${SYSTEMD_UNIT_NAME}.` }
    }
    if (!existsSync(unitPath)) {
      return {
        ok: true,
        message: `${SYSTEMD_UNIT_NAME} is not installed (run 'gots service install').`,
      }
    }
    // is-active exits 3 for an inactive unit, which is an answer rather than a failure.
    try {
      const status = await exec("systemctl", ["--user", "is-active", SYSTEMD_UNIT_NAME])
      const state = status.stdout.trim() || "active"
      return { ok: true, message: `${SYSTEMD_UNIT_NAME} is ${state}.` }
    } catch (err) {
      if (isMissingCommand(err)) {
        return { ok: false, message: "systemctl was not found on PATH." }
      }
      const state = failureOutput(err) || "inactive"
      return { ok: true, message: `${SYSTEMD_UNIT_NAME} is stopped (${state}).` }
    }
  }

  if (platform === "darwin") {
    const agentsDir = path.join(userHome, "Library", "LaunchAgents")
    const plistPath = path.join(agentsDir, `${LAUNCHD_LABEL}.plist`)
    const logDir = path.join(options.home, "logs")
    const uid = "uid" in options ? options.uid : process.getuid?.()
    const domain = uid === undefined ? null : `gui/${uid}`
    const target = domain ? `${domain}/${LAUNCHD_LABEL}` : null

    const isLoaded = () =>
      target
        ? succeeds(exec, "launchctl", ["print", target])
        : succeeds(exec, "launchctl", ["list", LAUNCHD_LABEL])
    // `launchctl stop` on a KeepAlive job only makes launchd start it again; unloading it stops it.
    const bootout = async () =>
      (target !== null && (await succeeds(exec, "launchctl", ["bootout", target]))) ||
      (await succeeds(exec, "launchctl", ["unload", plistPath]))
    const bootstrap = async () => {
      if (domain && (await succeeds(exec, "launchctl", ["bootstrap", domain, plistPath]))) return
      await exec("launchctl", ["load", "-w", plistPath])
    }

    if (action === "install") {
      await mkdir(agentsDir, { recursive: true })
      await mkdir(logDir, { recursive: true, mode: 0o700 })
      const content = renderLaunchdPlist({
        nodePath,
        entryPath: options.entryPath,
        port: options.port,
        home: options.home,
        logDir,
        envPath,
        bindHost,
      })
      await writeFile(plistPath, content, { mode: 0o644 })
      // A loaded job keeps its old definition until it is booted out, so a reinstall reloads it.
      if (await isLoaded()) await bootout()
      // Clears a disabled override an older `unload -w` may have left behind.
      if (target) await succeeds(exec, "launchctl", ["enable", target])
      await bootstrap()
      const lines = [`Installed and loaded ${plistPath}.`]
      if (npxNote) lines.push(npxNote)
      return { ok: true, message: lines.join("\n") }
    }
    if (action === "uninstall") {
      await bootout()
      if (existsSync(plistPath)) {
        await unlink(plistPath)
      }
      return { ok: true, message: `Removed ${plistPath}.` }
    }
    if (action === "stop") {
      const stopped = await bootout()
      return {
        ok: true,
        message: stopped ? `Stopped ${LAUNCHD_LABEL}.` : `${LAUNCHD_LABEL} was not running.`,
      }
    }
    if (!existsSync(plistPath)) {
      return {
        ok: action === "status",
        message: `${LAUNCHD_LABEL} is not installed (run 'gots service install').`,
      }
    }
    if (action === "start") {
      if (await isLoaded()) return { ok: true, message: `${LAUNCHD_LABEL} is already running.` }
      await bootstrap()
      return { ok: true, message: `Started ${LAUNCHD_LABEL}.` }
    }
    try {
      const status = target
        ? await exec("launchctl", ["print", target])
        : await exec("launchctl", ["list", LAUNCHD_LABEL])
      const state = /^\s*state = (.+)$/m.exec(status.stdout)?.[1]?.trim()
      const pid = /^\s*pid = (\d+)$/m.exec(status.stdout)?.[1]
      const detail = [state, pid && `pid ${pid}`].filter(Boolean).join(", ")
      return { ok: true, message: `${LAUNCHD_LABEL} is loaded${detail ? ` (${detail})` : ""}.` }
    } catch (err) {
      if (isMissingCommand(err)) {
        return { ok: false, message: "launchctl was not found on PATH." }
      }
      return { ok: true, message: `${LAUNCHD_LABEL} is stopped (not loaded).` }
    }
  }

  return {
    ok: false,
    message: `Service management is supported on Linux (systemd) and macOS (launchd), not '${platform}'.`,
  }
}
