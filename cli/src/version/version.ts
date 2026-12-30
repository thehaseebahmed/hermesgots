import { readFileSync } from "node:fs"
import path from "node:path"
import { CLI_VERSION } from "../model/types.ts"

/**
 * How this copy of gots was installed, judged from where its entry file lives. The Mac app keeps
 * its own copy in its data folder, `…/dev.hermesgots/cli/current/dist/main.js`, and carries one
 * in its bundle (ADR 0345).
 */
export function installKind(entryPath: string): "app" | "npx" | "global" | "checkout" {
  const parts = path.resolve(entryPath).split(path.sep)
  const at = parts.length - 1
  const appCopy = parts.slice(at - 4, at).join("/") === "dev.hermesgots/cli/current/dist"
  if (appCopy || parts.includes("Gots.app")) return "app"
  if (parts.includes("_npx")) return "npx"
  if (parts.includes("node_modules")) return "global"
  return "checkout"
}

export interface BuildInfo {
  /** The CLI's version as its package.json named it at build time. */
  version?: string | null
  /** The short commit the build came from; null where neither CI nor git could say. */
  commit: string | null
  /** When it was built, as an ISO time. */
  builtAt: string | null
}

/** What `scripts/build-info.mjs` wrote in a build's `dist` folder, or nothing where it wrote none. */
export function readBuildInfo(distDir: string): BuildInfo {
  try {
    const raw = JSON.parse(readFileSync(path.join(distDir, "build-info.json"), "utf8")) as {
      version?: unknown
      commit?: unknown
      builtAt?: unknown
    }
    return {
      version: typeof raw.version === "string" && raw.version ? raw.version : null,
      commit: typeof raw.commit === "string" && raw.commit ? raw.commit : null,
      builtAt: typeof raw.builtAt === "string" && raw.builtAt ? raw.builtAt : null,
    }
  } catch {
    return { version: null, commit: null, builtAt: null }
  }
}

/** The version and its commit as the app shows its own (`0.1.0 · abc1234`), `dev` where none is known. */
export function versionLabel(version: string, info: BuildInfo): string {
  return `${version} · ${info.commit ?? "dev"}`
}

/** Where this copy came from, judged from where its entry file lives. */
export function installedFrom(entryPath: string): string {
  const kind = installKind(entryPath)
  const dist = path.dirname(path.resolve(entryPath))
  if (kind === "checkout") return `Runs from a checkout at ${path.resolve(dist, "..", "..")}`
  if (kind === "app") return "Comes with the Gots Mac app, which updates it"
  // A copy packed from GitHub is the repository's root package, with the CLI under cli/.
  const fromGitHub = path.basename(path.dirname(path.dirname(dist))) === "cli"
  const source = fromGitHub ? "GitHub" : "npm"
  return kind === "npx" ? `Runs through npx, from ${source}` : `Installed from ${source}`
}

/** What `gots --version` prints: the app's About lines, then where this copy came from. */
export function versionReport(
  entryPath: string,
  options: { locale?: string; timeZone?: string } = {},
): string {
  const info = readBuildInfo(path.dirname(entryPath))
  const lines = [`Gots CLI v${versionLabel(CLI_VERSION, info)}`]
  if (info.builtAt) {
    const built = new Date(info.builtAt)
    if (!Number.isNaN(built.getTime())) {
      lines.push(
        `Built ${built.toLocaleString(options.locale, options.timeZone ? { timeZone: options.timeZone } : {})}`,
      )
    }
  }
  lines.push(installedFrom(entryPath))
  return `${lines.join("\n")}\n`
}
