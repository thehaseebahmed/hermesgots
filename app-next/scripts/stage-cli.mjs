/**
 * Stages the gots CLI the Mac app carries (ADR 0345): `cli/` built and its production dependencies
 * installed flat into `src-tauri/cli/`, which the bundle's `resources` copies into
 * `Contents/Resources/cli`. The app copies it into its data folder and runs it on its own pinned
 * Node (`src-tauri/local-host`), so a Mac needs no Node of its own.
 *
 * The Agent SDK's per-platform packages are left out: each carries a Claude Code binary of a few
 * hundred megabytes, and the CLI runs the user's own `claude` (`pathToClaudeCodeExecutable`), which
 * a host needs signed in anyway. Type declarations and source maps go too, which halves the folder.
 * `desktop:dev` and `desktop:build` run this first; it fails rather than stage a CLI without its
 * entry file or with a Claude Code binary.
 */
import { execFileSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
export const CLI_DIR = path.resolve(here, "../../cli")
export const STAGE_DIR = path.resolve(here, "../src-tauri/cli")

/** What a bundle must not carry: the SDK's Claude Code binaries, which the user's own replaces. */
export function unwanted(stage) {
  const scoped = path.join(stage, "node_modules", "@anthropic-ai")
  if (!existsSync(scoped)) return []
  return readdirSync(scoped).filter((name) => /^claude-agent-sdk-/.test(name))
}

function size(dir) {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    total += entry.isDirectory() ? size(full) : statSync(full).size
  }
  return total
}

/** Drops what only an editor or a debugger reads: type declarations and source maps. */
export function prune(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) prune(full)
    else if (/\.(d\.[cm]?ts|map)$/.test(entry.name)) rmSync(full)
  }
}

function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: "inherit" })
}

export function stageCli({ cli = CLI_DIR, stage = STAGE_DIR } = {}) {
  run("pnpm", ["install", "--frozen-lockfile"], cli)
  // `prepare`: the build without the typecheck, plus dist/build-info.json, which names the build the
  // app compares to decide whether its copy is current.
  run("pnpm", ["run", "prepare"], cli)
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })
  cpSync(path.join(cli, "dist"), path.join(stage, "dist"), { recursive: true })
  for (const file of ["package.json", "pnpm-lock.yaml", "README.md"]) {
    cpSync(path.join(cli, file), path.join(stage, file))
  }
  // No platform matches, so pnpm installs none of the SDK's per-platform packages. (`--no-optional`
  // with the flat layout refuses this lockfile as broken, in pnpm 10.)
  writeFileSync(
    path.join(stage, "pnpm-workspace.yaml"),
    "supportedArchitectures:\n  os: [none]\n  cpu: [none]\n",
  )
  run(
    "pnpm",
    [
      "install",
      "--prod",
      "--frozen-lockfile",
      "--ignore-scripts",
      // Flat, so the bundle carries plain folders rather than pnpm's links into its store.
      "--config.node-linker=hoisted",
      "--config.confirmModulesPurge=false",
    ],
    stage,
  )
  prune(path.join(stage, "node_modules"))
  for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml"])
    rmSync(path.join(stage, file), { force: true })
  if (!existsSync(path.join(stage, "dist", "main.js")))
    throw new Error("The staged CLI has no dist/main.js.")
  if (!existsSync(path.join(stage, "dist", "build-info.json")))
    throw new Error("The staged CLI has no dist/build-info.json.")
  const extra = unwanted(stage)
  if (extra.length > 0) throw new Error(`The staged CLI carries ${extra.join(", ")}.`)
  return { stage, bytes: size(stage) }
}

const entry = process.argv[1]
if (entry && pathToFileURL(path.resolve(entry)).href === import.meta.url) {
  // The CLI is a Mac app's own host (ADR 0345). Another platform stages nothing, and the Windows
  // bundle names no `cli/` resource (tauri.windows.conf.json drops it).
  if (process.platform !== "darwin") {
    console.log("the gots CLI is the Mac app's: nothing to stage here")
    process.exit(0)
  }
  try {
    const { stage, bytes } = stageCli()
    console.log(`staged the gots CLI in ${stage} (${(bytes / 1e6).toFixed(1)} MB)`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
