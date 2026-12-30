// The release decision, in one place: whether a date can be a release, what that release contains,
// and what its notes say. A release is an annotated dated tag on main's head; the workflow does the
// tag, the gates and the publishes, and asks this for the decision.
//
//   node .github/scripts/release.mjs decide --date 2026.09.17 [--notes <path>] [--site-url <url>]
//   node .github/scripts/release.mjs describe --tag v2026.09.17
//
// `decide` reads the repository's state (git, the version files, `changed-areas.sh`), decides, and
// either writes the outputs and the notes and exits 0, or says why it refuses and exits 1 — so a run
// that refuses cuts no tag. `describe` answers what a tag moved, for the workflows that publish one
// that already exists. docs/adr/0004-a-release-is-a-dated-tag-on-main.md is what this implements.
import { execFileSync } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { compareVersions, versionParts } from "../../app-next/src/lib/version-compare.ts"

const PLUGIN_INSTALL = "thehaseebahmed/hermesgots/plugin"

/** The file that carries each artifact's version, and the only place a bump is looked for. */
const VERSION_FILE = { app: "app-next/package.json", plugin: "plugin/plugin.yaml" }

const refuse = (reason) => ({ ok: false, reason })

/** A release tag: a date, dotted, so tags sort as dates and read as versions. */
const RELEASE_TAG = /^v\d{4}\.\d{2}\.\d{2}$/

export function releaseTags(tags) {
  return tags.filter((tag) => RELEASE_TAG.test(tag)).sort()
}

/** The release a tag is measured from: the newest dated tag before it, or nothing for the first. */
export function previousRelease(tags, tag) {
  const earlier = releaseTags(tags).filter((earlier) => earlier < tag)
  return earlier.length ? earlier[earlier.length - 1] : null
}

/** What's wrong with a date, or null: the tag's shape, a real day, and not one yet to come. */
function dateProblem(date, today) {
  if (!/^\d{4}\.\d{2}\.\d{2}$/.test(String(date ?? ""))) {
    return `"${date}" is not a date like 2026.09.17`
  }
  const [year, month, day] = date.split(".").map(Number)
  const real = new Date(Date.UTC(year, month - 1, day))
  const exists =
    real.getUTCFullYear() === year && real.getUTCMonth() === month - 1 && real.getUTCDate() === day
  if (!exists) return `"${date}" is not a day any calendar has`
  if (date > today) return `"${date}" is in the future (today is ${today})`
  return null
}

/** Whether an artifact that moved had its version bumped; null when the record is consistent. */
function versionProblem(kind, version, before) {
  const file = VERSION_FILE[kind]
  const now = String(version ?? "")
  if (versionParts(now) === null) {
    return (
      `${file}'s version (${version ?? "none"}) isn't one a release can read, and a release names ` +
      `every version it contains`
    )
  }
  if (before === undefined || before === null) return null
  const order = compareVersions(now, String(before))
  if (order === null) {
    return (
      `${file} goes forward from ${before}, which the last release carried and this gate can't read: ` +
      `a comparison that can't be made is not a version that moved`
    )
  }
  if (order === 0) {
    return (
      `${file} is still ${version}, which the last release carried: bump it — the ${kind} changed ` +
      `in this release, and a release publishes what moved`
    )
  }
  if (order < 0) {
    return (
      `${file} goes backwards: ${version} where the last release carried ${before}. A release ` +
      `records the version it publishes, and that record can't claim to be older than the one before it`
    )
  }
  return null
}

/**
 * The release itself: a refusal with its reason, or the decision — the tag, what moved, the versions
 * it ties together, and its notes. Pure: every input is in `state`.
 */
export function decideRelease(state) {
  const { date, today, tags = [], moved = {}, previous = null } = state
  const tag = `v${date}`

  const problem = dateProblem(date, today)
  if (problem) return refuse(`${problem}. A release is a dated tag, so the date is its name`)

  if (tags.includes(tag)) {
    return refuse(
      `${tag} is already a release. A tag is never moved: cut the next date, or publish what that ` +
        `one carries by hand — gh workflow run deploy.yml --ref ${tag} -f promote=true`,
    )
  }

  const app = Boolean(moved.app)
  const plugin = Boolean(moved.plugin)
  if (!app && !plugin) {
    return refuse(
      previous
        ? `nothing to release: nothing under app-next/ or plugin/ moved since ${previous.tag}`
        : "nothing to release: nothing under app-next/ or plugin/ has moved",
    )
  }

  const appProblem = app ? versionProblem("app", state.appVersion, previous?.appVersion) : null
  if (appProblem) return refuse(appProblem)
  const pluginProblem = plugin
    ? versionProblem("plugin", state.pluginVersion, previous?.pluginVersion)
    : null
  if (pluginProblem) return refuse(pluginProblem)

  const order = compareVersions(
    String(state.pluginVersion ?? ""),
    String(state.minPluginVersion ?? ""),
  )
  if (order !== null && order < 0) {
    return refuse(
      `the app needs plugin ${state.minPluginVersion} or newer — MIN_PLUGIN_VERSION in ` +
        `app-next/src/lib/plugin-version.ts — and this release's plugin is ${state.pluginVersion}: the app would ` +
        `demand a plugin that doesn't exist at ${tag}. Raise plugin/plugin.yaml's version, or lower ` +
        `MIN_PLUGIN_VERSION`,
    )
  }

  const decision = {
    ok: true,
    tag,
    date,
    moved: { app, plugin },
    versions: {
      app: state.appVersion,
      plugin: state.pluginVersion,
      minPlugin: state.minPluginVersion,
    },
  }
  decision.notes = releaseNotes({ ...state, ...decision })
  return decision
}

/**
 * The release's record, and the only place the three versions are tied together — nothing in the
 * repository carries another artifact's version. It says what moved, what it installs as, and how to
 * publish the app again if the publish was refused.
 */
export function releaseNotes(state) {
  const { tag, commit, moved, versions, previous, commitsSince, siteUrl } = state
  const lines = [`# ${tag}`, ""]

  const from = `From \`${commit}\` on \`main\``
  if (previous) {
    const after = commitsSince
      ? `, ${commitsSince} commits after the last release, ${previous.tag}`
      : ""
    lines.push(`${from}${after}.`, "")
  } else {
    lines.push(`${from} — the first release: there is no release before it.`, "")
  }

  const unchanged = previous ? `unchanged since ${previous.tag}` : "unchanged"
  lines.push("| | Version | In this release |", "| --- | --- | --- |")
  if (moved.app) {
    lines.push(
      `| App | \`${versions.app}\` | published: a production deploy, at 15 of the team's credits |`,
      `| Android | \`${versions.app}\` | the signed release APK, attached below, which installs over ` +
        `any older build |`,
      `| Mac | \`${versions.app}\` | the dmg and the signed update every installed Mac app on Stable ` +
        `takes, attached below |`,
      `| Windows | \`${versions.app}\` | the setup executable, attached below (ADR 0347) |`,
    )
  } else {
    lines.push(
      `| App | \`${versions.app}\` | ${unchanged}: nothing published, no APK, no Mac build and no ` +
        `Windows installer; the Mac update feed is carried forward from the last release |`,
    )
  }
  lines.push(
    moved.plugin
      ? `| Plugin | \`${versions.plugin}\` | install it at this tag |`
      : `| Plugin | \`${versions.plugin}\` | ${unchanged} |`,
    "| Website | — | not part of a release: Netlify publishes it on a merge |",
    "",
  )

  lines.push(`The app requires plugin \`${versions.minPlugin}\` or newer.`, "")
  lines.push(
    "## Installing this release",
    "",
    "```",
    `hermes plugins install ${PLUGIN_INSTALL} --ref ${tag}`,
    "```",
    "",
  )
  if (siteUrl) lines.push(`The app is at ${siteUrl}.`, "")

  if (moved.app) {
    lines.push(
      "## If the app was refused",
      "",
      "A production deploy is the one call Netlify meters, and a team out of credits is refused on it " +
        "alone. The tag stands either way; this is how to publish it afterwards:",
      "",
      "```",
      `gh workflow run deploy.yml --ref ${tag} -f promote=true`,
      "```",
      "",
    )
  }
  return lines.join("\n")
}

/**
 * What shipped between two revisions: the paths a release publishes — the app and the plugin, the two
 * artifacts a release names a version for. This is deliberately not `changed-areas.sh`'s vocabulary,
 * which asks what a diff could break: there a documentation or CI change moves every gate and ships
 * nothing, and `netlify.toml` — which changes how the app's site is served without changing what it
 * does — counts as the app because it belongs in the app's gates, not because a release publishes it.
 */
export function shippedPaths(paths) {
  const shipped = { app: false, plugin: false }
  for (const file of paths) {
    if (file.startsWith("app-next/")) shipped.app = true
    else if (file.startsWith("plugin/")) shipped.plugin = true
  }
  return shipped
}

/**
 * What moved from a release's base to its head. A revision that isn't here — the first release, a tag
 * this checkout hasn't fetched — moves everything: the answer that publishes, never the one that
 * quietly does nothing.
 */
function movedBetween(base, head = "HEAD") {
  if (!base || !resolves(base) || !resolves(head)) return { app: true, plugin: true }
  return shippedPaths(git("diff", "--name-only", base, head).split("\n").filter(Boolean))
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()

/** Every tag this checkout has; the dated ones are what a release measures itself from. */
const repoTags = () => git("tag", "--list").split("\n").filter(Boolean)

const gitQuiet = (...args) => {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return ""
  }
}

const resolves = (revision) => Boolean(gitQuiet("rev-parse", "--verify", `${revision}^{commit}`))

const pluginVersionOf = (text) => /^version:\s*"?([^"\s]+)"?/m.exec(text)?.[1] ?? null

/** A package's version at a revision, or null when that tag predates the package file. */
function appVersionAt(tag, path = "app-next/package.json") {
  let shown
  try {
    shown = git("show", `${tag}:${path}`)
  } catch {
    return null
  }
  return JSON.parse(shown).version
}

function outputs(pairs) {
  const text = Object.entries(pairs)
    .map(([key, value]) => `${key}=${value}\n`)
    .join("")
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, text)
  process.stdout.write(text)
}

/** The app's floor, from the file this checkout owns; a checkout without it is a refusal. */
async function pluginFloor() {
  try {
    const module = await import(pathToFileURL(resolve("app-next/src/lib/plugin-version.ts")).href)
    return module.MIN_PLUGIN_VERSION
  } catch (error) {
    console.error(
      "app-next/src/lib/plugin-version.ts cannot be read, so the app's plugin floor is unknown: " +
        error.message.split("\n")[0],
    )
    process.exit(1)
  }
}

async function decide(args) {
  const today = new Date().toISOString().slice(0, 10).replaceAll("-", ".")
  const date = typeof args.date === "string" ? args.date : today
  const tag = `v${date}`
  const tags = repoTags()
  const previousTag = previousRelease(tags, tag)

  const minPluginVersion = await pluginFloor()

  const decision = decideRelease({
    date,
    today,
    tags,
    commit: git("rev-parse", "--short=7", "HEAD"),
    commitsSince: previousTag ? Number(git("rev-list", "--count", `${previousTag}..HEAD`)) : null,
    moved: movedBetween(previousTag),
    appVersion: JSON.parse(readFileSync("app-next/package.json", "utf8")).version,
    pluginVersion: pluginVersionOf(readFileSync("plugin/plugin.yaml", "utf8")),
    minPluginVersion,
    previous: previousTag
      ? {
          tag: previousTag,
          appVersion: appVersionAt(previousTag),
          pluginVersion: pluginVersionOf(git("show", `${previousTag}:plugin/plugin.yaml`)),
        }
      : null,
    siteUrl: typeof args["site-url"] === "string" ? args["site-url"] : "",
  })

  if (!decision.ok) {
    const line = `no release was cut: ${decision.reason}`
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${line}`)
    console.error(line)
    process.exit(1)
  }

  if (args.notes) writeFileSync(args.notes, `${decision.notes}\n`)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, decision.notes)
  if (!args.notes) process.stdout.write(`${decision.notes}\n`)

  outputs({
    tag: decision.tag,
    app: String(decision.moved.app),
    plugin: String(decision.moved.plugin),
    app_version: decision.versions.app,
    plugin_version: decision.versions.plugin,
  })
  console.log(
    `cutting ${decision.tag}: app ${decision.moved.app ? "published" : "unchanged"}, ` +
      `plugin ${decision.moved.plugin ? "bumped" : "unchanged"}`,
  )
}

function describe(args) {
  if (typeof args.tag !== "string") {
    console.error("describe needs --tag v2026.09.17")
    process.exit(2)
  }
  // A tag this checkout doesn't have would answer "everything moved" and build an APK for the wrong
  // thing, so say so instead.
  if (!resolves(args.tag)) {
    console.error(`describe needs a tag this checkout has: ${args.tag} isn't one (fetch the tags)`)
    process.exit(2)
  }
  const previousTag = previousRelease(repoTags(), args.tag)
  const moved = movedBetween(previousTag, args.tag)
  // The APK's name is the tag's own version. Only a release that moved the app builds one, so a tag
  // whose package.json this can't read is still a release when nothing app-side moved.
  let appVersion = ""
  try {
    appVersion = JSON.parse(git("show", `${args.tag}:app-next/package.json`)).version
  } catch (error) {
    if (moved.app) {
      console.error(`${args.tag} carries no app-next/package.json a release can read: ${error.message.split("\n")[0]}`)
      process.exit(1)
    }
  }
  if (moved.app && versionParts(String(appVersion ?? "")) === null) {
    console.error(
      `app-next/package.json at ${args.tag} carries ${JSON.stringify(appVersion)}, which is not a version ` +
        "like 0.1.0 or 0.1.0-beta.1",
    )
    process.exit(1)
  }
  outputs({
    tag: args.tag,
    previous: previousTag ?? "",
    app: String(moved.app),
    plugin: String(moved.plugin),
    app_version: appVersion,
  })
}

async function main(argv) {
  const [mode, ...rest] = argv
  const args = {}
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith("--")) continue
    const next = rest[i + 1]
    args[rest[i].slice(2)] = next === undefined || next.startsWith("--") ? true : rest[++i]
  }
  if (mode === "decide") return decide(args)
  if (mode === "describe") return describe(args)
  console.error(
    "usage: release.mjs decide --date YYYY.MM.DD [--notes <path>] [--site-url <url>]\n" +
      "       release.mjs describe --tag vYYYY.MM.DD",
  )
  process.exit(2)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv.slice(2))
