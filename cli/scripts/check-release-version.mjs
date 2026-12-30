// Fails a release whose tag, cli/package.json and CLI_VERSION disagree, so npm never gets a
// version the running service would report differently.
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

export function releaseVersionProblems({ tag, packageVersion, sourceVersion }) {
  const problems = []
  if (!sourceVersion) {
    problems.push("CLI_VERSION was not found in src/model/types.ts.")
  } else if (sourceVersion !== packageVersion) {
    problems.push(
      `CLI_VERSION ${sourceVersion} does not match cli/package.json version ${packageVersion}.`,
    )
  }
  if (tag !== undefined && tag !== `cli-v${packageVersion}`) {
    problems.push(
      `Tag ${tag} does not match cli/package.json version (expected cli-v${packageVersion}).`,
    )
  }
  return problems
}

export function readReleaseVersions(cliDir) {
  const pkg = JSON.parse(readFileSync(path.join(cliDir, "package.json"), "utf8"))
  const source = readFileSync(path.join(cliDir, "src", "model", "types.ts"), "utf8")
  const sourceVersion = /^export const CLI_VERSION = "([^"]+)"/m.exec(source)?.[1]
  return { packageVersion: pkg.version, sourceVersion }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const tag = process.argv[2]
  const problems = releaseVersionProblems({ tag, ...readReleaseVersions(cliDir) })
  for (const problem of problems) process.stderr.write(`::error::${problem}\n`)
  process.exit(problems.length === 0 ? 0 : 1)
}
