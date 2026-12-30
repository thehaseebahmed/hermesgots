// Builds the CLI when the repository itself is installed, as `npx <repo-url>` does. Netlify
// installs the repository root on every app deploy, where the CLI is neither wanted nor buildable.
import { execFileSync } from "node:child_process"
import { chmodSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { writeBuildInfo } from "./build-info.mjs"

if (process.env.NETLIFY) {
  process.stdout.write("Skipping the Gots CLI build on Netlify.\n")
  process.exit(0)
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")
const tsc = createRequire(path.join(root, "package.json")).resolve("typescript/bin/tsc")
execFileSync(process.execPath, [tsc, "-p", path.join(root, "cli", "tsconfig.build.json")], {
  stdio: "inherit",
})
chmodSync(path.join(root, "cli", "dist", "main.js"), 0o755)
writeBuildInfo(path.join(root, "cli"))
