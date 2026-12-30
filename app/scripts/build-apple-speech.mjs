/**
 * Builds Apple Speech's helper (`src-tauri/apple-speech/gots-speech.swift`), the small Swift program
 * that runs macOS 26's own speech model for the Mac app, into `src-tauri/binaries/`, where the
 * bundle's `externalBin` takes it from. A universal binary under every name Tauri asks for: each
 * architecture's build copies its own triple's file, and the universal bundle reads the universal one.
 * It targets macOS 14, the app's floor for dictation; on a Mac below 26 it answers that Apple's model
 * needs 26, and an SDK older than 26's builds a helper that says it can't.
 */
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export const SOURCE = "apple-speech/gots-speech.swift"
export const NAMES = [
  "gots-speech-universal-apple-darwin",
  "gots-speech-aarch64-apple-darwin",
  "gots-speech-x86_64-apple-darwin",
]
const ARCHES = ["arm64", "x86_64"]
const FLOOR = "14.0"

async function main() {
  // Apple Speech is macOS 26's own model. Another platform builds nothing here, and the Windows
  // bundle names no sidecar (`externalBin` is empty in tauri.windows.conf.json).
  if (process.platform !== "darwin") {
    console.log("Apple Speech is macOS's: nothing to build here")
    return
  }
  const root = fileURLToPath(new URL("../src-tauri/", import.meta.url))
  const source = join(root, SOURCE)
  const out = join(root, "binaries")
  mkdirSync(out, { recursive: true })
  const built = NAMES.map((name) => join(out, name))
  const fresh = built.every(
    (file) => existsSync(file) && statSync(file).mtimeMs >= statSync(source).mtimeMs,
  )
  if (fresh) return console.log("have gots-speech")
  const work = mkdtempSync(join(tmpdir(), "gots-speech-"))
  try {
    const slices = ARCHES.map((arch) => {
      const slice = join(work, arch)
      execFileSync(
        "xcrun",
        [
          "swiftc",
          "-O",
          "-parse-as-library",
          "-target",
          `${arch}-apple-macos${FLOOR}`,
          source,
          "-o",
          slice,
        ],
        { stdio: "inherit" },
      )
      return slice
    })
    execFileSync("lipo", ["-create", ...slices, "-output", built[0]], { stdio: "inherit" })
    for (const file of built.slice(1)) copyFileSync(built[0], file)
    console.log("built gots-speech")
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const entry = process.argv[1]
if (entry && pathToFileURL(resolve(entry)).href === import.meta.url) main()
