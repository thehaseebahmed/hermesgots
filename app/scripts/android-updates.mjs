/**
 * The Android app's update feed, one file on each of the two channels (ADR 0360):
 *
 *   node scripts/android-updates.mjs feed <out.json> --version V --code C --tag T --apk <path>
 *     The `android.json` a release or the rolling `latest` pre-release carries: the version, its
 *     build code, the APK every phone downloads and the APK's sha256.
 *
 * Two channels, two feeds. Stable is the newest GitHub release's `android.json`. Latest is
 * `android.json` on the rolling `latest` pre-release, which every merge's build rewrites
 * (android.yml). The phone names the same two addresses (UpdateRules.kt).
 */
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { basename } from "node:path"
import { pathToFileURL } from "node:url"

export const REPOSITORY = "thehaseebahmed/hermesgots"
export const FEED_NAME = "android.json"
export const FEED = `https://github.com/${REPOSITORY}/releases/latest/download/${FEED_NAME}`
/** The rolling pre-release every merge to main is published to. */
export const LATEST_TAG = "latest"
export const LATEST_FEED = `https://github.com/${REPOSITORY}/releases/download/${LATEST_TAG}/${FEED_NAME}`

export function buildFeed({ version, code, tag, apk, sha256, date = new Date() }) {
  const versionCode = Number(code)
  if (!version || !tag || !apk || !sha256?.trim()) {
    throw new Error("a feed needs a version, a code, a tag, an APK and its sha256")
  }
  if (!Number.isInteger(versionCode) || versionCode <= 0) {
    throw new Error(`a feed needs a positive whole build code, not ${code}`)
  }
  const url = `https://github.com/${REPOSITORY}/releases/download/${tag}/${encodeURIComponent(basename(apk))}`
  return {
    version,
    versionCode,
    url,
    sha256: sha256.trim(),
    pub_date: date.toISOString(),
  }
}

function sha256Of(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function option(args, name) {
  const at = args.indexOf(name)
  return at === -1 ? undefined : args[at + 1]
}

function main([command, out, ...args]) {
  if (command === "feed" && out) {
    const apk = option(args, "--apk")
    const feed = buildFeed({
      version: option(args, "--version"),
      code: option(args, "--code"),
      tag: option(args, "--tag"),
      apk,
      sha256: apk ? sha256Of(apk) : undefined,
    })
    writeFileSync(out, `${JSON.stringify(feed, null, 2)}\n`)
    return 0
  }
  console.error(
    "usage: android-updates.mjs feed <out> --version V --code C --tag T --apk <path>",
  )
  return 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
