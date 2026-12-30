// The release decision, in one place: whether main's head can be a release, what that release is called,
// and what its notes say. A release is an annotated tag on main's head named after the app's version;
// the workflow does the tag, the gates and the publishes, and asks this for the decision.
//
//   node .github/scripts/release.mjs decide [--notes <path>] [--site-url <url>]
//   node .github/scripts/release.mjs describe [--tag v0.1.0-beta]
//
// `decide` reads the repository's state (git and the version files), decides, and either writes the
// outputs and the notes and exits 0, or says why it refuses and exits 1 — so a run that refuses cuts
// no tag. `describe` answers which release a tag is, or the head commit's with no tag named, for the
// workflows that build one. docs/adr/0356-a-release-is-named-after-the-app-version.md is what this
// implements.
import { execFileSync } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { compareVersions, versionParts } from "../../app/src/lib/version-compare.ts"

const PLUGIN_INSTALL = "thehaseebahmed/hermesgots/plugin"

/** The files a release reads its versions from, and the only places a bump is looked for. */
const APP_FILE = "app/package.json"
const PLUGIN_FILE = "plugin/plugin.yaml"

const refuse = (reason) => ({ ok: false, reason })

/**
 * The release tags among a repository's, oldest first: a `v` and a version. The CLI's own `cli-v*`
 * tags and the rolling `latest` are neither.
 */
export function releaseTags(tags) {
  return tags
    .filter((tag) => tag.startsWith("v") && versionParts(tag) !== null)
    .sort((one, other) => compareVersions(one, other))
}

const isReleaseTag = (tag) => releaseTags([tag]).length === 1

/** What's wrong with the app's version as the next release's name, or null. */
function nameProblem(appVersion, tags) {
  const tag = `v${appVersion}`
  if (!isReleaseTag(tag)) {
    return (
      `${APP_FILE}'s version (${appVersion ?? "none"}) can't name a release: it has to be a version ` +
      `like 0.1.0 or 0.1.0-beta.1`
    )
  }
  const newest = releaseTags(tags).at(-1)
  if (!newest) return null
  if (tags.includes(tag)) {
    return (
      `${tag} is already a release, and a tag is never moved: bump ${APP_FILE}'s version, or publish ` +
      `what that release carries by hand — gh workflow run deploy.yml --ref ${tag} -f promote=true`
    )
  }
  if (compareVersions(tag, newest) < 0) {
    return `${APP_FILE} goes backwards: ${appVersion}, where the newest release is ${newest}`
  }
  return null
}

/** What's wrong with the version of a plugin that moved since the last release, or null. */
function pluginProblem(version, before) {
  if (versionParts(String(version ?? "")) === null) {
    return `${PLUGIN_FILE}'s version (${version ?? "none"}) isn't one a release can read`
  }
  if (before === undefined) return null
  const order = compareVersions(String(version), String(before))
  if (order === null) {
    return `${PLUGIN_FILE} goes forward from ${before}, which the last release carried and this gate can't read`
  }
  if (order === 0) {
    return `${PLUGIN_FILE} is still ${version}, which the last release carried, and the plugin changed since: bump it`
  }
  if (order < 0) {
    return `${PLUGIN_FILE} goes backwards: ${version}, where the last release carried ${before}`
  }
  return null
}

/**
 * The release itself: a refusal with its reason, or the decision — the tag and its notes. Pure: every
 * input is in `state`.
 */
export function decideRelease(state) {
  const { appVersion, tags, pluginMoved, previous } = state
  const problem =
    nameProblem(appVersion, tags) ??
    (pluginMoved ? pluginProblem(state.pluginVersion, previous?.pluginVersion) : null)
  if (problem) return refuse(problem)

  const tag = `v${appVersion}`
  const order = compareVersions(
    String(state.pluginVersion ?? ""),
    String(state.minPluginVersion ?? ""),
  )
  if (order !== null && order < 0) {
    return refuse(
      `the app needs plugin ${state.minPluginVersion} or newer — MIN_PLUGIN_VERSION in ` +
        `app/src/lib/plugin-version.ts — and this release's plugin is ${state.pluginVersion}: the app would ` +
        `demand a plugin that doesn't exist at ${tag}. Raise plugin/plugin.yaml's version, or lower ` +
        `MIN_PLUGIN_VERSION`,
    )
  }

  return { ok: true, tag, notes: releaseNotes({ ...state, tag }) }
}

/**
 * The release's record, and the only place the app's and the plugin's versions are tied together. It
 * says what is in the release, what it installs as, and how to publish the app again if the publish
 * was refused.
 */
function releaseNotes(state) {
  const { tag, commit, appVersion, pluginVersion, pluginMoved, previous, commitsSince, siteUrl } = state
  const lines = [`# ${tag}`, ""]

  const from = `From \`${commit}\` on \`main\``
  if (previous) {
    lines.push(`${from}, ${commitsSince} commits after the last release, ${previous.tag}.`, "")
  } else {
    lines.push(`${from} — the first release: there is no release before it.`, "")
  }

  lines.push(
    "| | Version | In this release |",
    "| --- | --- | --- |",
    `| App | \`${appVersion}\` | published with the share page: two production deploys, at 15 of the team's credits each |`,
    `| Android | \`${appVersion}\` | the signed release APK, attached below, which installs over ` +
      `any older build |`,
    `| Mac | \`${appVersion}\` | the dmg and the signed update every installed Mac app on Stable ` +
      `takes, attached below |`,
    `| Windows | \`${appVersion}\` | the setup executable, attached below (ADR 0347) |`,
    pluginMoved
      ? `| Plugin | \`${pluginVersion}\` | install it at this tag |`
      : `| Plugin | \`${pluginVersion}\` | unchanged since ${previous.tag} |`,
    "| Website | — | not part of a release: Netlify publishes it on a merge |",
    "",
    `The app requires plugin \`${state.minPluginVersion}\` or newer.`,
    "",
  )
  lines.push(
    "## Installing this release",
    "",
    "```",
    `hermes plugins install ${PLUGIN_INSTALL} --ref ${tag}`,
    "```",
    "",
  )
  if (siteUrl) lines.push(`The app is at ${siteUrl}.`, "")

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
  return lines.join("\n")
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()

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

const appVersionOf = (text) => JSON.parse(text).version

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
    const module = await import(pathToFileURL(resolve("app/src/lib/plugin-version.ts")).href)
    return module.MIN_PLUGIN_VERSION
  } catch (error) {
    console.error(
      "app/src/lib/plugin-version.ts cannot be read, so the app's plugin floor is unknown: " +
        error.message.split("\n")[0],
    )
    process.exit(1)
  }
}

async function decide(args) {
  const tags = repoTags()
  const previousTag = releaseTags(tags).at(-1)

  const decision = decideRelease({
    tags,
    commit: git("rev-parse", "--short=7", "HEAD"),
    commitsSince: previousTag ? Number(git("rev-list", "--count", `${previousTag}..HEAD`)) : null,
    // The first release carries a plugin nobody has had yet, so it counts as moved.
    pluginMoved: !previousTag || git("diff", "--name-only", previousTag, "HEAD", "--", "plugin") !== "",
    appVersion: appVersionOf(readFileSync(APP_FILE, "utf8")),
    pluginVersion: pluginVersionOf(readFileSync(PLUGIN_FILE, "utf8")),
    minPluginVersion: await pluginFloor(),
    previous: previousTag
      ? {
          tag: previousTag,
          pluginVersion: pluginVersionOf(git("show", `${previousTag}:${PLUGIN_FILE}`)),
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

  outputs({ tag: decision.tag })
}

/** Which release `args.tag` is, or the newest on the head commit: its tag and the version it builds. */
function describe(args) {
  const fail = (reason) => {
    if (process.env.GITHUB_ACTIONS) console.log(`::error::${reason}`)
    console.error(reason)
    process.exit(1)
  }
  const tag =
    typeof args.tag === "string"
      ? args.tag
      : releaseTags(git("tag", "--points-at", "HEAD").split("\n")).at(-1)
  if (!tag) fail("the head commit has no release tag: the Release workflow cuts one from main")
  if (!isReleaseTag(tag)) fail(`${tag} isn't a release tag: a release is a version, like v0.1.0-beta`)
  if (!resolves(tag)) fail(`${tag} isn't a tag this checkout has (fetch the tags)`)
  const appVersion = appVersionOf(git("show", `${tag}:${APP_FILE}`))
  if (tag !== `v${appVersion}`) fail(`${tag} carries the app at ${appVersion}, and a release is named after it`)
  outputs({ tag, app_version: appVersion })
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
    "usage: release.mjs decide [--notes <path>] [--site-url <url>]\n" +
      "       release.mjs describe [--tag v0.1.0-beta]",
  )
  process.exit(2)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv.slice(2))
