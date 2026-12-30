/**
 * This Mac as a host (ADR 0345): the page's side of the shell's `local_host_*` commands
 * (`src-tauri/src/local_host.rs`). The shell installs and runs the gots CLI the app carries and
 * answers an address and key; linking them is the page's own link flow, which makes this Mac the
 * device's sync server or adds it to the group the device already syncs with.
 */
import { desktopInvoke } from "./desktop.ts"

/** Who holds Tailscale Serve's port 8443 on this Mac. */
export type ServePort = "free" | "ours" | "other"

/** What the shell knows about this Mac as a host. */
export interface LocalHostState {
  setUp: boolean
  /** The address the app linked, once it has. */
  url: string | null
  running: boolean
  /** The CLI build the app runs, or carries before setup: `v0.1.0 · abc1234`. */
  version: string | null
  /** Whether Claude Code is installed, which the CLI needs to have a bot at all. */
  claude: boolean
  /** Tailscale, while it is connected: the address Serve would carry, and who holds its port. */
  tailscale: { address: string; port: ServePort } | null
  /** A migration of a manually installed CLI, while it runs, awaits its link or waits to retry. */
  migration: LocalHostMigration | null
}

/** Where a migration of a manually installed gots CLI stands. */
export interface LocalHostMigration {
  status: "running" | "failed" | "awaiting_link" | "done"
  done: LocalHostMigrationStep[]
  /** The step being run, or the one that failed. */
  step: LocalHostMigrationStep | null
  error: string | null
  /** The address and key to link once the shell has finished its steps. */
  linked: LocalHostLink | null
}

/** The steps migrating a manually installed CLI runs, in order. */
export type LocalHostMigrationStep = "node" | "cli" | "link" | "service" | "uninstall" | "path"

/** The steps a setup or migration reports as it reaches them. */
export type LocalHostStep = "node" | "cli" | "tailscale" | "link" | "service" | "uninstall" | "path"

/** What the page links: the CLI's address and its default profile's key. */
export interface LocalHostLink {
  url: string
  key: string
}

type Invoke = typeof desktopInvoke

export function localHostState(invoke: Invoke = desktopInvoke): Promise<LocalHostState> {
  return invoke<LocalHostState>("local_host_state")
}

/** Installs, links and starts the CLI on this Mac, on its Tailscale address when `tailscale`. */
export function setUpLocalHost(
  tailscale: boolean,
  invoke: Invoke = desktopInvoke,
): Promise<LocalHostLink> {
  return invoke<LocalHostLink>("local_host_setup", { tailscale })
}

/** Migrates a manually installed CLI to the app's copy. Answers the address and key to link. */
export function localHostMigrate(invoke: Invoke = desktopInvoke): Promise<LocalHostLink> {
  return invoke<LocalHostLink>("local_host_migrate")
}

/** Tells the shell the page linked the migration's address and key: this Mac is now a host. */
export function localHostMigrationDone(invoke: Invoke = desktopInvoke): Promise<void> {
  return invoke<void>("local_host_migration_done")
}

export function localHostService(
  action: "start" | "stop" | "restart",
  invoke: Invoke = desktopInvoke,
): Promise<void> {
  return invoke<void>("local_host_service", { action })
}

/** Opens the Mac's folder picker and adds the folder as a project; nothing when it was closed. */
export function addLocalProject(invoke: Invoke = desktopInvoke): Promise<string | null> {
  return invoke<string | null>("local_host_add_project")
}

/** Hears each step a running setup reaches. Answers the way to stop listening. */
export async function onLocalHostStep(hear: (step: LocalHostStep) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event")
  return listen<LocalHostStep>("local-host://step", ({ payload }) => hear(payload))
}

/** What a setup is doing, in the words its progress line shows. */
export function stepLabel(step: LocalHostStep | undefined): string {
  switch (step) {
    case "node":
      return "Installing Node…"
    case "cli":
      return "Installing gots CLI…"
    case "tailscale":
      return "Turning on Tailscale Serve…"
    case "link":
      return "Linking…"
    case "service":
      return "Starting it…"
    case "uninstall":
      return "Removing old gots CLI…"
    case "path":
      return "Adding gots to PATH…"
    default:
      return "Setting up…"
  }
}

/** Whether a setup can put the CLI on Tailscale: connected, with port 8443 free or already ours. */
export function tailscaleReady(state: LocalHostState | undefined): boolean {
  return Boolean(state?.tailscale && state.tailscale.port !== "other")
}

/** The address a setup would link at, without its scheme: what the rows show. */
export function shownAddress(url: string): string {
  return url.replace(/^https?:\/\//, "")
}

/**
 * Sets this Mac up and links it, through the same flow a QR code runs (`link` is
 * `linkHostFromEntry`). It is kept apart from `setUpLocalHost` so a refused link says the link's own
 * words while the CLI stays installed for the next try.
 */
export async function linkThisMac(
  tailscale: boolean,
  link: (url: string, key: string) => Promise<unknown>,
  invoke: Invoke = desktopInvoke,
): Promise<LocalHostLink> {
  const linked = await setUpLocalHost(tailscale, invoke)
  await link(linked.url, linked.key)
  return linked
}

/**
 * Links a migration the shell already finished, then marks it done. The boot recovery calls this
 * with the address and key `local_host_state` reports for an interrupted run.
 */
export async function completeLocalHostMigration(
  linked: LocalHostLink,
  link: (url: string, key: string) => Promise<unknown>,
  invoke: Invoke = desktopInvoke,
): Promise<LocalHostLink> {
  await link(linked.url, linked.key)
  await localHostMigrationDone(invoke)
  return linked
}

/**
 * Migrates a manually installed CLI, links the address and key the shell answers through the
 * page's own link flow, then marks it done. A refused link keeps the shell's `awaiting_link` state
 * for the next launch to finish.
 */
export async function migrateThisMac(
  link: (url: string, key: string) => Promise<unknown>,
  invoke: Invoke = desktopInvoke,
): Promise<LocalHostLink> {
  const linked = await localHostMigrate(invoke)
  return completeLocalHostMigration(linked, link, invoke)
}
