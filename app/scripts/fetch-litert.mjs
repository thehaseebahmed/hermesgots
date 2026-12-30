/**
 * Fetches the LiteRT runtime the desktop app's dictation loads: Google's prebuilt shared library, at
 * the version Android's Gradle pins (`android/app/build.gradle`), into `src-tauri/lib/`, where the
 * bundle carries it — `macOS.frameworks` into `Contents/Frameworks` on a Mac, the Windows bundle's
 * `resources` into `lib/` beside the installed exe. The files are not committed (about 10–30 MB), so
 * `desktop:dev` and `desktop:build` run this first; a file already there with the pinned hash is left
 * alone, and a download that hashes wrong is deleted and fails the build rather than shipping.
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

export const LITERT_VERSION = "2.4.1"

/** The folder each system's runtime is published under. A system absent here carries none. */
const PLATFORMS = {
  darwin: "macos_arm64",
  win32: "windows_x86_64",
}

/** Each file a Mac carries, by the sha256 of the copy Google serves at the pinned version. */
export const LITERT_FILES = {
  "libLiteRt.dylib": "ec90ef9bce0d1b469613d89b5f1553a0fde4cd01caf47ea137d387ac99300e91",
  "libLiteRtMetalAccelerator.dylib":
    "3b21e74f1f799908373b56b3fa2ea2caa13a99305c8c8a2e36175ad7f3e3a515",
}

/** Each file a Windows machine carries, by the same rule. There is no Metal accelerator there. */
export const WINDOWS_LITERT_FILES = {
  "libLiteRt.dll": "53b670367453f5bb88984fa5f8731228d974b8212131391e023521b7feb68fd9",
}

/** The files the build on `platform` carries: the DLL for Windows, the dylibs for everything else. */
export function filesFor(platform = process.platform) {
  return platform === "win32" ? WINDOWS_LITERT_FILES : LITERT_FILES
}

const baseOf = (platform) =>
  `https://storage.googleapis.com/litert/binaries/${LITERT_VERSION}/${PLATFORMS[platform]}/`

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")

async function fetchOne(dir, base, name, hash) {
  const target = new URL(name, dir)
  if (existsSync(target) && sha256(readFileSync(target)) === hash) return false
  const response = await fetch(base + name)
  if (!response.ok) throw new Error(`${name}: ${response.status} from ${base}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const got = sha256(bytes)
  if (got !== hash) throw new Error(`${name}: sha256 ${got}, expected ${hash}`)
  const part = new URL(`${name}.part`, dir)
  writeFileSync(part, bytes)
  renameSync(part, target)
  return true
}

async function main() {
  const platform = process.platform
  if (!PLATFORMS[platform]) {
    console.log(`no LiteRT runtime for ${platform}: nothing to fetch`)
    return
  }
  const dir = new URL("../src-tauri/lib/", import.meta.url)
  mkdirSync(dir, { recursive: true })
  const base = baseOf(platform)
  for (const [name, hash] of Object.entries(filesFor(platform))) {
    try {
      const fetched = await fetchOne(dir, base, name, hash)
      console.log(`${fetched ? "fetched" : "have"} ${name} (LiteRT ${LITERT_VERSION}, ${platform})`)
    } catch (error) {
      rmSync(new URL(`${name}.part`, dir), { force: true })
      console.error(error instanceof Error ? error.message : error)
      process.exit(1)
    }
  }
}

/**
 * Whether Node was asked to run this file. It compares file URLs, not `"file://" + path`: on Windows
 * `process.argv[1]` is `C:\\...`, which no file URL ever equals, so the string form silently did
 * nothing there and the bundle was built without a runtime.
 */
export function isEntry(point = process.argv[1], moduleUrl = import.meta.url) {
  if (!point) return false
  try {
    return pathToFileURL(resolve(point)).href === moduleUrl
  } catch {
    return false
  }
}

if (isEntry()) await main()
