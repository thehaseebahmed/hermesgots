import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { CLI_VERSION } from "../src/model/types.ts"
import {
  installKind,
  packedFilename,
  resolveGitHubRef,
  runUpdate,
  serviceEntryPath,
} from "../src/update/update.ts"

/** A stand-in for npm, systemctl and launchctl that records each call. */
async function fakeTools({
  published = null,
  installedVersion = "0.2.0",
  npmMajor = 12,
  fail = {},
} = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "gots-update-"))
  const globalRoot = path.join(root, "global", "node_modules")
  const installDir = path.join(globalRoot, "@hermesgots", "cli")
  const userHome = path.join(root, "home")
  await mkdir(userHome, { recursive: true })
  const calls = []
  const exec = async (command, args) => {
    const call = [command, ...args].join(" ")
    calls.push(call)
    for (const [prefix, stderr] of Object.entries(fail)) {
      if (call.startsWith(prefix)) throw Object.assign(new Error("failed"), { stderr })
    }
    if (call === "npm view @hermesgots/cli version") {
      if (!published) throw Object.assign(new Error("404"), { stderr: "npm error code E404" })
      return { stdout: `${published}\n`, stderr: "" }
    }
    if (call === "npm root -g") return { stdout: `${globalRoot}\n`, stderr: "" }
    if (command === "git" && args[0] === "ls-remote") {
      const sha = "c0ffee0".padEnd(40, "1")
      return {
        stdout: `${sha}\tHEAD\n${"b".repeat(40)}\trefs/heads/main\n${sha}\trefs/heads/feature\n`,
        stderr: "",
      }
    }
    if (command === "npm" && args[0] === "pack") {
      const dest = args[args.indexOf("--pack-destination") + 1]
      const filename = "hermesgots-cli-0.0.0.tgz"
      await writeFile(path.join(dest, filename), "tgz")
      // npm 11 prints an array, npm 12 an object keyed by package name; the prepare script's own
      // output comes first on the same stream either way.
      const entry = { name: "@hermesgots/cli", version: "0.0.0", filename }
      const json = npmMajor >= 12 ? { "@hermesgots/cli": entry } : [entry]
      return {
        stdout: `> prepare\n> node scripts/root-prepare.mjs\n22\n${JSON.stringify(json, null, 2)}\n`,
        stderr: "",
      }
    }
    if (command === "npm" && args[0] === "install") {
      // An install replaces the package's folder. A tarball packed from GitHub is the repository's
      // root package with the CLI under cli/; the npm package is the CLI itself.
      await rm(installDir, { recursive: true, force: true })
      const fromGitHub = args.at(-1).endsWith(".tgz")
      const cliDir = fromGitHub ? path.join(installDir, "cli") : installDir
      await mkdir(path.join(cliDir, "dist"), { recursive: true })
      await writeFile(path.join(cliDir, "dist", "main.js"), "")
      // npm fetches a GitHub source as a tarball, so that build knows no commit.
      await writeFile(
        path.join(cliDir, "dist", "build-info.json"),
        JSON.stringify({
          version: installedVersion,
          commit: fromGitHub ? null : "abc1234",
          builtAt: "2026-12-26T11:40:00.000Z",
        }),
      )
      if (fromGitHub) {
        await writeFile(
          path.join(installDir, "package.json"),
          JSON.stringify({ name: "@hermesgots/cli", version: "0.0.0" }),
        )
      }
      // The root package ships cli/dist but not cli/package.json.
      if (!fromGitHub) {
        await writeFile(
          path.join(cliDir, "package.json"),
          JSON.stringify({ name: "@hermesgots/cli", version: installedVersion }),
        )
      }
    }
    return { stdout: "", stderr: "" }
  }
  return {
    exec,
    calls,
    userHome,
    installDir,
    entry: path.join(installDir, "cli", "dist", "main.js"),
    npmEntry: path.join(installDir, "dist", "main.js"),
    cleanup: () => rm(root, { recursive: true, force: true }),
  }
}

async function installUnit(userHome, entry) {
  const dir = path.join(userHome, ".config", "systemd", "user")
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, "gots.service"), `ExecStart=/usr/bin/node ${entry} serve\n`)
}

test("how gots was installed is read from where it runs", () => {
  assert.equal(installKind("/usr/lib/node_modules/@hermesgots/cli/cli/dist/main.js"), "global")
  assert.equal(
    installKind("/home/me/.npm/_npx/ab12/node_modules/@hermesgots/cli/cli/dist/main.js"),
    "npx",
  )
  assert.equal(installKind("/home/me/src/hermesgots/cli/dist/main.js"), "checkout")
  const appCopy = "/Users/me/Library/Application Support/dev.hermesgots/cli/current/dist/main.js"
  assert.equal(installKind(appCopy), "app")
  assert.equal(installKind("/Applications/Gots.app/Contents/Resources/cli/dist/main.js"), "app")
  // The app's copy keeps its own node_modules beside it, which is no global install.
  assert.equal(installKind("/Users/me/src/cli/current/dist/main.js"), "checkout")
})

test("the Mac app's copy is left for the app to update", async () => {
  const calls = []
  const result = await runUpdate({
    entryPath: "/Users/me/Library/Application Support/dev.hermesgots/cli/current/dist/main.js",
    exec: async (command, args) => {
      calls.push([command, ...args].join(" "))
      return { stdout: "", stderr: "" }
    },
    platform: "darwin",
    userHome: "/Users/me",
  })
  assert.equal(result.ok, false)
  assert.match(result.message, /Gots Mac app/)
  assert.deepEqual(calls, [], "nothing is installed over it")
})

test("before npm publishing it builds from GitHub, installs the package file and restarts the service", async () => {
  const tools = await fakeTools()
  try {
    await installUnit(tools.userHome, `"${tools.entry}"`)
    const result = await runUpdate({
      entryPath: tools.entry,
      exec: tools.exec,
      platform: "linux",
      userHome: tools.userHome,
    })
    assert.equal(result.ok, true, result.message)
    const pack = tools.calls.find((c) => c.startsWith("npm pack"))
    assert.match(
      pack,
      /^npm pack --allow-git=all github:thehaseebahmed\/hermesgots#c0ffee01{33} --pack-destination \S+ --json$/,
    )
    const install = tools.calls.find((c) => c.startsWith("npm install -g"))
    assert.match(install, /^npm install -g --ignore-scripts \S+hermesgots-cli-0\.0\.0\.tgz$/)
    assert.ok(tools.calls.includes("systemctl --user restart gots.service"))
    assert.match(
      result.message,
      /Updated gots to 0\.2\.0 · c0ffee0 from GitHub thehaseebahmed\/hermesgots/,
    )
    assert.match(result.message, /Restarted gots\.service/)
  } finally {
    await tools.cleanup()
  }
})

test("--ref picks a GitHub branch, and a failed build says why without installing", async () => {
  const tools = await fakeTools({ fail: { "npm pack": "npm error could not find branch nope" } })
  try {
    const result = await runUpdate({
      entryPath: tools.entry,
      exec: tools.exec,
      from: "github",
      ref: "nope",
      platform: "linux",
      userHome: tools.userHome,
    })
    assert.equal(result.ok, false)
    assert.match(result.message, /could not find branch nope/)
    assert.ok(
      tools.calls.some((c) =>
        c.startsWith("git ls-remote https://github.com/thehaseebahmed/hermesgots.git nope"),
      ),
    )
    assert.ok(
      tools.calls.some((c) =>
        c.startsWith("npm pack --allow-git=all github:thehaseebahmed/hermesgots#nope "),
      ),
    )
    assert.equal(
      tools.calls.some((c) => c.startsWith("npm install")),
      false,
    )
    assert.equal(tools.calls.includes("npm view @hermesgots/cli version"), false)
  } finally {
    await tools.cleanup()
  }
})

test("once published it installs from npm, and does nothing when already on the latest", async () => {
  const newer = await fakeTools({ published: "9.9.9", installedVersion: "9.9.9" })
  try {
    const result = await runUpdate({
      entryPath: newer.entry,
      exec: newer.exec,
      platform: "linux",
      userHome: newer.userHome,
    })
    assert.equal(result.ok, true, result.message)
    assert.ok(newer.calls.includes("npm install -g @hermesgots/cli@9.9.9"))
    assert.equal(
      newer.calls.some((c) => c.startsWith("npm pack")),
      false,
    )
    // No service is installed, so none is restarted.
    assert.equal(
      newer.calls.some((c) => c.startsWith("systemctl")),
      false,
    )
    assert.match(result.message, /Updated gots to 9\.9\.9 · abc1234 from npm\./)
  } finally {
    await newer.cleanup()
  }

  const same = await fakeTools({ published: CLI_VERSION })
  try {
    const result = await runUpdate({
      entryPath: same.entry,
      exec: same.exec,
      platform: "linux",
      userHome: same.userHome,
    })
    assert.equal(result.ok, true)
    assert.match(result.message, /is the latest version/)
    assert.equal(
      same.calls.some((c) => c.startsWith("npm install")),
      false,
    )
  } finally {
    await same.cleanup()
  }
})

test("a checkout is told to pull, and --from npm before publishing is refused", async () => {
  const tools = await fakeTools()
  try {
    const checkout = await runUpdate({
      entryPath: "/home/me/src/hermesgots/cli/dist/main.js",
      exec: tools.exec,
    })
    assert.equal(checkout.ok, false)
    assert.match(checkout.message, /checkout at \/home\/me\/src\/hermesgots/)
    assert.equal(tools.calls.length, 0)

    const early = await runUpdate({ entryPath: tools.entry, exec: tools.exec, from: "npm" })
    assert.equal(early.ok, false)
    assert.match(early.message, /isn't on npm yet/)
  } finally {
    await tools.cleanup()
  }
})

test("a service on another copy is left alone with a pointer, and macOS restarts through launchd", async () => {
  const tools = await fakeTools()
  try {
    await installUnit(
      tools.userHome,
      "/home/me/.npm/_npx/ab12/node_modules/@hermesgots/cli/cli/dist/main.js",
    )
    const linux = await runUpdate({
      entryPath: tools.entry,
      exec: tools.exec,
      platform: "linux",
      userHome: tools.userHome,
    })
    assert.equal(linux.ok, true)
    assert.equal(
      tools.calls.some((c) => c.startsWith("systemctl")),
      false,
    )
    assert.match(linux.message, /gots service install/)

    const agents = path.join(tools.userHome, "Library", "LaunchAgents")
    await mkdir(agents, { recursive: true })
    await writeFile(
      path.join(agents, "dev.hermesgots.cli.plist"),
      `<key>ProgramArguments</key>\n<array>\n<string>/usr/bin/node</string>\n<string>${tools.entry}</string>\n</array>`,
    )
    const mac = await runUpdate({
      entryPath: tools.entry,
      exec: tools.exec,
      platform: "darwin",
      userHome: tools.userHome,
      uid: 501,
    })
    assert.equal(mac.ok, true)
    assert.ok(tools.calls.includes("launchctl kickstart -k gui/501/dev.hermesgots.cli"))
    assert.match(mac.message, /Restarted dev\.hermesgots\.cli/)
  } finally {
    await tools.cleanup()
  }
})

test("npm pack's file name is read from npm 11's array or npm 12's object, past prepare output", () => {
  const entry = { filename: "hermesgots-cli-0.0.0.tgz" }
  assert.equal(packedFilename(JSON.stringify([entry], null, 2)), entry.filename)
  assert.equal(
    packedFilename(
      `> prepare\n22\n{ not json\n${JSON.stringify({ "@hermesgots/cli": entry }, null, 2)}\n`,
    ),
    entry.filename,
  )
  assert.equal(packedFilename("> prepare\nno json here\n"), null)
})

test("the service's entry file is read from a unit or a plist, quoted or escaped", () => {
  assert.equal(
    serviceEntryPath(
      '[Service]\nExecStart=/usr/bin/node "/home/a b/%%x/$$y/main.js" serve --port 8765\n',
      "linux",
    ),
    "/home/a b/%x/$y/main.js",
  )
  assert.equal(
    serviceEntryPath("ExecStart=/usr/bin/node /g/main.js serve\n", "linux"),
    "/g/main.js",
  )
  const plist = `<key>Label</key>\n<string>dev.hermesgots.cli</string>\n<key>ProgramArguments</key>\n<array>\n<string>/usr/bin/node</string>\n<string>/g/R&amp;D/main.js</string>\n<string>serve</string>\n</array>`
  assert.equal(serviceEntryPath(plist, "darwin"), "/g/R&D/main.js")
  assert.equal(serviceEntryPath("[Service]\n", "linux"), null)
})

test("on npm 11 the GitHub path reads the array, and the version is the CLI's, not the root's", async () => {
  const tools = await fakeTools({ npmMajor: 11, installedVersion: "0.3.1" })
  try {
    const result = await runUpdate({
      entryPath: tools.entry,
      exec: tools.exec,
      platform: "linux",
      userHome: tools.userHome,
    })
    assert.equal(result.ok, true, result.message)
    assert.match(result.message, /Updated gots to 0\.3\.1 · c0ffee0 from GitHub/)
  } finally {
    await tools.cleanup()
  }
})

test("a service whose entry file the install replaced is not restarted onto nothing", async () => {
  // Installed from GitHub (cli/dist/main.js), then updated from npm, which ships dist/main.js.
  const tools = await fakeTools({ published: "9.9.9", installedVersion: "9.9.9" })
  try {
    await installUnit(tools.userHome, tools.entry)
    const result = await runUpdate({
      entryPath: tools.entry,
      exec: tools.exec,
      platform: "linux",
      userHome: tools.userHome,
    })
    assert.equal(result.ok, true, result.message)
    assert.equal(
      tools.calls.some((c) => c.startsWith("systemctl")),
      false,
    )
    assert.match(result.message, /moved gots' entry file.*gots service install/)
  } finally {
    await tools.cleanup()
  }
})

test("a GitHub ref resolves to the commit it names now, a tag through its peeled commit", async () => {
  const a = "a".repeat(40)
  const t = "1".repeat(40)
  const peeled = "2".repeat(40)
  const calls = []
  const exec = async (command, args) => {
    calls.push([command, ...args].join(" "))
    if (args.at(-1) === "broken") throw new Error("no network")
    return {
      stdout: `${a}\tHEAD\n${a}\trefs/heads/main\n${t}\trefs/tags/v1\n${peeled}\trefs/tags/v1^{}\n`,
      stderr: "",
    }
  }
  assert.equal(await resolveGitHubRef(exec, undefined), a)
  assert.equal(await resolveGitHubRef(exec, "main"), a)
  assert.equal(await resolveGitHubRef(exec, "v1"), peeled)
  assert.equal(await resolveGitHubRef(exec, "gone"), null)
  assert.equal(await resolveGitHubRef(exec, "broken"), null)
  const full = "F".repeat(40)
  const before = calls.length
  assert.equal(await resolveGitHubRef(exec, full), full.toLowerCase())
  assert.equal(calls.length, before, "a full commit needs no lookup")
})
