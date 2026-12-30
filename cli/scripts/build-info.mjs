// Writes dist/build-info.json beside the built entry file: the version, commit and build time,
// so `gots --version` reads `v0.1.0 · abc1234` and `Built …` the way the app's About line does
// (app-next/vite.config.ts). Every build path runs it: pnpm build, prepare, and root-prepare.mjs.
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

/** The commit's first 7, as the deployed app shows it: Netlify's or CI's ref first, else git's. */
export function buildCommit(cliDir, env = process.env) {
  const ref = env.COMMIT_REF || env.GITHUB_SHA
  if (ref) return ref.slice(0, 7)
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: cliDir,
      // An inherited GIT_DIR would name another repository's commit (cli/AGENTS.md, "Safe git").
      env: Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith("GIT_"))),
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim()
      .slice(0, 7)
  } catch {
    return null
  }
}

export function writeBuildInfo(cliDir, env = process.env, now = new Date()) {
  // The CLI's own version travels with it: a copy packed from GitHub ships cli/dist without
  // cli/package.json, and the root manifest's version is not the CLI's.
  const { version } = JSON.parse(readFileSync(path.join(cliDir, "package.json"), "utf8"))
  const info = { version, commit: buildCommit(cliDir, env), builtAt: now.toISOString() }
  mkdirSync(path.join(cliDir, "dist"), { recursive: true })
  writeFileSync(path.join(cliDir, "dist", "build-info.json"), `${JSON.stringify(info)}\n`)
  return info
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeBuildInfo(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."))
}
