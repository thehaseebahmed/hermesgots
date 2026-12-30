/**
 * The Mac app's update feed, the two files a release needs for it (ADR 0311):
 *
 *   node scripts/mac-updates.mjs config <out.json> [--artifacts] [--main-build RUN]
 *     The `tauri build --config` overlay: the updater's public key, from TAURI_UPDATER_PUBKEY, and the
 *     feed it reads. `--artifacts` also asks for the signed update bundle, which only a build that
 *     publishes one makes, since signing it needs the private key. `--main-build` gives a merge's
 *     build a version of its own (`0.1.0-beta.main.512`), so each one is a different build to the
 *     updater. With no key set it writes `{}`: the build is the same app, and the shell skips the
 *     updater (src-tauri/src/update.rs). With a key the overlay always names the version, from
 *     package.json, so the bundle reports the version its feed announces.
 *
 *   node scripts/mac-updates.mjs feed <out.json> --version V --tag T --bundle NAME --signature FILE
 *     The `latest.json` a release carries: the version, and the bundle every Mac downloads — one
 *     universal bundle, named for both architectures a Mac reports.
 *
 * Two channels, two feeds. Stable is the newest GitHub release's `latest.json`, so a release that
 * didn't move the app copies the previous one forward (release.yml) rather than leaving the feed
 * missing. Latest is `mac.json` on the rolling `latest` pre-release, which every merge's build rewrites
 * (macos.yml). The shell names the same two addresses (update.rs).
 */
import { readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

export const REPOSITORY = "thehaseebahmed/hermesgots"
export const FEED = `https://github.com/${REPOSITORY}/releases/latest/download/latest.json`
/** The rolling pre-release every merge to main is published to. */
export const LATEST_TAG = "latest"
export const LATEST_FEED = `https://github.com/${REPOSITORY}/releases/download/${LATEST_TAG}/mac.json`
/** The targets the updater asks for on a Mac: the running machine's. A universal bundle is both. */
export const MAC_TARGETS = ["darwin-aarch64", "darwin-x86_64"]

/** A merge's build version: the app's own, marked as main's and numbered by the run. */
export function mainVersion(version, run) {
  if (!version || !/^\d+$/.test(String(run ?? "")))
    throw new Error("a main build needs a version and a run number")
  return `${version}${version.includes("-") ? "." : "-"}main.${run}`
}

export function buildConfig(pubkey, { artifacts = false, version } = {}) {
  const key = pubkey?.trim()
  if (!key) return {}
  return {
    ...(version ? { version } : {}),
    ...(artifacts ? { bundle: { createUpdaterArtifacts: true } } : {}),
    plugins: { updater: { pubkey: key, endpoints: [FEED] } },
  }
}

export function buildFeed({ version, tag, bundle, signature, date = new Date() }) {
  if (!version || !tag || !bundle || !signature?.trim()) {
    throw new Error("a feed needs a version, a tag, a bundle and its signature")
  }
  const url = `https://github.com/${REPOSITORY}/releases/download/${tag}/${encodeURIComponent(bundle)}`
  const entry = { url, signature: signature.trim() }
  return {
    version,
    pub_date: date.toISOString(),
    platforms: Object.fromEntries(MAC_TARGETS.map((target) => [target, entry])),
  }
}

function option(args, name) {
  const at = args.indexOf(name)
  return at === -1 ? undefined : args[at + 1]
}

function main([command, out, ...args]) {
  if (command === "config" && out) {
    const run = option(args, "--main-build")
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    const config = buildConfig(process.env.TAURI_UPDATER_PUBKEY, {
      artifacts: args.includes("--artifacts"),
      // Always package.json's (or main's numbered form of it): the version the feed announces is
      // the one the bundle must report, or the updater would reinstall it on every check.
      version: run === undefined ? pkg.version : mainVersion(pkg.version, run),
    })
    if (!config.plugins)
      console.log("TAURI_UPDATER_PUBKEY is not set: this build won't update itself")
    writeFileSync(out, `${JSON.stringify(config, null, 2)}\n`)
    return 0
  }
  if (command === "feed" && out) {
    const signatureFile = option(args, "--signature")
    const feed = buildFeed({
      version: option(args, "--version"),
      tag: option(args, "--tag"),
      bundle: option(args, "--bundle"),
      signature: signatureFile ? readFileSync(signatureFile, "utf8") : undefined,
    })
    writeFileSync(out, `${JSON.stringify(feed, null, 2)}\n`)
    return 0
  }
  console.error(
    "usage: mac-updates.mjs config <out> [--artifacts] [--main-build RUN] | feed <out> --version V --tag T --bundle NAME --signature FILE",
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
