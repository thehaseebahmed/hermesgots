import assert from "node:assert/strict"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { execFile } from "node:child_process"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import { collectStatus, formatStatus } from "../src/diagnostics/status.ts"
import { formatDoctor, runDoctor, TESTED_CLAUDE_VERSION } from "../src/diagnostics/doctor.ts"
import { runLink } from "../src/link/link.ts"
import {
  installedBindHost,
  renderLaunchdPlist,
  renderSystemdUnit,
  runServiceCommand,
} from "../src/service/manager.ts"
import { HostStore } from "../src/store/host-store.ts"
import { configPath, jobsPath, keysPath, profileDir } from "../src/store/paths.ts"
import { ensurePrivateDir } from "../src/store/fs.ts"
import { CLI_VERSION } from "../src/model/types.ts"
import { readReleaseVersions, releaseVersionProblems } from "../scripts/check-release-version.mjs"

const execFileAsync = promisify(execFile)

function commandFailure(code, stdout = "") {
  return Object.assign(new Error(`Command failed with exit code ${code}`), {
    code,
    stdout,
    stderr: "",
  })
}

test("service manager: Linux systemd unit install prints lingering note and never runs loginctl", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t10-linux-"))
  const home = path.join(userHome, ".gots")
  const executed = []
  const exec = async (cmd, args) => {
    executed.push([cmd, ...args])
    return {
      stdout: cmd === "systemctl" && args.includes("is-active") ? "active\n" : "",
      stderr: "",
    }
  }
  try {
    const unit = renderSystemdUnit({
      nodePath: "/usr/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      port: 8765,
      home,
      envPath: "/usr/local/bin:/usr/bin",
    })
    assert.match(unit, /ExecStart=\/usr\/bin\/node \/opt\/gots\/dist\/main\.js serve --port 8765/)
    assert.match(unit, /Environment=GOTS_HOME=/)
    assert.match(unit, /WantedBy=default\.target/)

    const installed = await runServiceCommand("install", {
      platform: "linux",
      userHome,
      home,
      port: 8765,
      nodePath: "/usr/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      user: "alice",
      envPath: "/usr/local/bin:/usr/bin",
      exec,
    })
    assert.match(installed.message, /loginctl enable-linger alice/)
    assert.match(installed.message, /logout/i)
    assert.equal(
      executed.some(([cmd]) => cmd === "loginctl"),
      false,
      "must never invoke loginctl silently",
    )
    const unitFile = await readFile(
      path.join(userHome, ".config", "systemd", "user", "gots.service"),
      "utf8",
    )
    assert.equal(unitFile, unit)

    for (const action of ["start", "stop", "status", "uninstall"]) {
      const out = await runServiceCommand(action, {
        platform: "linux",
        userHome,
        home,
        port: 8765,
        nodePath: "/usr/bin/node",
        entryPath: "/opt/gots/dist/main.js",
        exec,
      })
      assert.equal(out.ok, true)
    }
    assert.equal(
      executed.some(([cmd]) => cmd === "loginctl"),
      false,
    )
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("service manager: macOS launchd plist generation and lifecycle commands", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t10-mac-"))
  const home = path.join(userHome, ".gots")
  const executed = []
  const exec = async (cmd, args) => {
    executed.push([cmd, ...args])
    return { stdout: "", stderr: "" }
  }
  try {
    const plist = renderLaunchdPlist({
      nodePath: "/usr/local/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      port: 8765,
      home,
      logDir: path.join(home, "logs"),
      envPath: "/opt/homebrew/bin:/usr/bin",
    })
    assert.match(plist, /<key>Label<\/key>\s*<string>dev\.hermesgots\.cli<\/string>/)
    assert.match(plist, /<key>ProgramArguments<\/key>/)
    assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/)
    assert.match(plist, /<key>KeepAlive<\/key>\s*<true\/>/)

    const installed = await runServiceCommand("install", {
      platform: "darwin",
      userHome,
      home,
      port: 8765,
      nodePath: "/usr/local/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      envPath: "/opt/homebrew/bin:/usr/bin",
      uid: 501,
      exec,
    })
    assert.equal(installed.ok, true)
    assert.ok(executed.some(([cmd]) => cmd === "launchctl"))
    const plistFile = await readFile(
      path.join(userHome, "Library", "LaunchAgents", "dev.hermesgots.cli.plist"),
      "utf8",
    )
    assert.equal(plistFile, plist)

    for (const action of ["start", "stop", "status", "uninstall"]) {
      const out = await runServiceCommand(action, {
        platform: "darwin",
        userHome,
        home,
        port: 8765,
        nodePath: "/usr/local/bin/node",
        entryPath: "/opt/gots/dist/main.js",
        uid: 501,
        exec,
      })
      assert.equal(out.ok, true)
    }
    assert.equal(
      executed.some(([cmd, sub]) => cmd === "launchctl" && sub === "stop"),
      false,
      "launchctl stop only makes launchd restart a KeepAlive job",
    )

    const unsupported = await runServiceCommand("install", {
      platform: "win32",
      userHome,
      home,
      port: 8765,
      nodePath: "node",
      entryPath: "main.js",
      exec,
    })
    assert.equal(unsupported.ok, false)
    assert.match(unsupported.message, /linux|macos|unsupported/i)
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("status reports url, health, agents, live runs, next routine, and never leaks API keys", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t10-status-"))
  const home = path.join(userHome, ".gots")
  try {
    const linked = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [
        { kind: "claude", path: "/usr/bin/claude", version: TESTED_CLAUDE_VERSION },
      ],
    })
    await ensurePrivateDir(profileDir(home, "default"))
    await writeFile(
      jobsPath(home, "default"),
      JSON.stringify({
        schema: 1,
        jobs: [
          {
            id: "job_1",
            name: "Morning brief",
            enabled: true,
            next_run_at: "2026-12-27T09:00:00.000Z",
          },
        ],
        runs: [],
      }),
      { mode: 0o600 },
    )

    const report = await collectStatus({
      home,
      userHome,
      port: 8765,
      store: await HostStore.open(home),
      detectAgents: async () => [
        { kind: "claude", path: "/usr/bin/claude", version: TESTED_CLAUDE_VERSION },
      ],
      fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    })
    const text = formatStatus(report)
    assert.match(text, /https:\/\/box\.example/)
    assert.match(text, /running|healthy/i)
    assert.match(text, /claude/i)
    assert.match(text, /2026-12-27T09:00:00\.000Z/)
    assert.equal(text.includes(linked.defaultKey), false, "status must never leak API keys")
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("doctor verifies node, agents, git, file permissions (fails on 0644), health, HTTPS, and never leaks keys", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t10-doc-"))
  const home = path.join(userHome, ".gots")
  try {
    const linked = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [
        { kind: "claude", path: "/usr/bin/claude", version: TESTED_CLAUDE_VERSION },
      ],
    })
    await chmod(configPath(home), 0o600)
    await chmod(keysPath(home), 0o600)

    const okReport = await runDoctor({
      home,
      userHome,
      port: 8765,
      nodeVersion: "22.23.5",
      detectAgents: async () => [
        { kind: "claude", path: "/usr/bin/claude", version: TESTED_CLAUDE_VERSION },
      ],
      checkGit: async () => "git version 2.43.0",
      fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    })
    assert.equal(okReport.ok, true)
    const okText = formatDoctor(okReport)
    assert.equal(okText.includes(linked.defaultKey), false)

    // Loosen keys.json permissions to 0644 -> doctor MUST fail permissions check.
    await chmod(keysPath(home), 0o644)
    const badPerm = await runDoctor({
      home,
      userHome,
      port: 8765,
      nodeVersion: "22.23.5",
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "9.9.9" }],
      checkGit: async () => "git version 2.43.0",
      fetchFn: async (url) => {
        if (String(url).startsWith("https://")) throw new Error("unreachable")
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      },
    })
    assert.equal(badPerm.ok, false)
    assert.ok(badPerm.checks.some((c) => c.name === "permissions" && c.level === "fail"))
    assert.ok(badPerm.checks.some((c) => c.name === "claude_version" && c.level === "warn"))
    assert.ok(badPerm.checks.some((c) => c.name === "https_reachability" && c.level === "warn"))
    assert.equal(formatDoctor(badPerm).includes(linked.defaultKey), false)
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("service manager warns when installing a service pointing into npm _npx cache", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t10-npx-"))
  const home = path.join(userHome, ".gots")
  const exec = async () => ({ stdout: "", stderr: "" })
  try {
    const installed = await runServiceCommand("install", {
      platform: "linux",
      userHome,
      home,
      port: 8765,
      nodePath: "/usr/bin/node",
      entryPath: "/home/alice/.npm/_npx/abc123/node_modules/@hermesgots/cli/cli/dist/main.js",
      user: "alice",
      exec,
    })
    assert.equal(installed.ok, true)
    assert.match(installed.message, /_npx/)
    assert.match(installed.message, /npm install -g/)
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("root package.json enables npx <repo-url> and stays in sync with cli/package.json", async () => {
  const rootPkgPath = new URL("../../package.json", import.meta.url)
  const cliPkgPath = new URL("../package.json", import.meta.url)
  const rootPkg = JSON.parse(await readFile(rootPkgPath, "utf8"))
  const cliPkg = JSON.parse(await readFile(cliPkgPath, "utf8"))

  assert.equal(rootPkg.private, true)
  assert.equal(rootPkg.type, "module")
  assert.deepEqual(rootPkg.bin, { gots: "./cli/dist/main.js" })
  assert.ok(Array.isArray(rootPkg.files) && rootPkg.files.includes("cli/dist"))
  assert.ok(rootPkg.files.includes("cli/README.md"))
  assert.equal(rootPkg.scripts?.prepare, "node cli/scripts/root-prepare.mjs")
  assert.equal(rootPkg.version, cliPkg.version)
  assert.equal(rootPkg.engines?.node, cliPkg.engines?.node)
  assert.deepEqual(rootPkg.dependencies, cliPkg.dependencies)

  assert.equal(typeof cliPkg.scripts?.prepare, "string")
  assert.doesNotMatch(cliPkg.scripts.prepare, /\bpnpm\b/)
})

test("service units carry the installing shell's PATH, escaped for systemd and plist", async () => {
  const unit = renderSystemdUnit({
    nodePath: "/usr/bin/node",
    entryPath: "/opt/gots/dist/main.js",
    port: 8765,
    home: "/home/alice/.gots",
    envPath: '/mnt/c/Program Files/node:/usr/bin:/odd"dir:/100%',
  })
  assert.ok(
    unit.includes('Environment="PATH=/mnt/c/Program Files/node:/usr/bin:/odd\\"dir:/100%%"\n'),
    unit,
  )
  assert.match(unit, /^Environment=GOTS_HOME=\/home\/alice\/\.gots$/m)
  assert.doesNotMatch(
    renderSystemdUnit({ nodePath: "n", entryPath: "e", port: 1, home: "/h" }),
    /PATH=/,
  )

  const plist = renderLaunchdPlist({
    nodePath: "/usr/local/bin/node",
    entryPath: "/opt/gots/dist/main.js",
    port: 8765,
    home: "/Users/alice/.gots",
    logDir: "/Users/alice/.gots/logs",
    envPath: "/opt/homebrew/bin:/Users/alice/R&D <tools>:/usr/bin",
  })
  assert.match(
    plist,
    /<key>PATH<\/key>\s*<string>\/opt\/homebrew\/bin:\/Users\/alice\/R&amp;D &lt;tools&gt;:\/usr\/bin<\/string>/,
  )

  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-path-"))
  try {
    await runServiceCommand("install", {
      platform: "linux",
      userHome,
      home: path.join(userHome, ".gots"),
      port: 8765,
      nodePath: "/usr/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      user: "alice",
      envPath: "/home/alice/.local/bin:/usr/bin",
      exec: async () => ({ stdout: "", stderr: "" }),
    })
    const unitFile = await readFile(
      path.join(userHome, ".config", "systemd", "user", "gots.service"),
      "utf8",
    )
    assert.match(unitFile, /^Environment=PATH=\/home\/alice\/\.local\/bin:\/usr\/bin$/m)
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("service manager: Linux install reloads, enables and restarts so a reinstall applies", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-reinstall-"))
  const executed = []
  try {
    await runServiceCommand("install", {
      platform: "linux",
      userHome,
      home: path.join(userHome, ".gots"),
      port: 8765,
      nodePath: "/usr/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      user: "alice",
      envPath: "/usr/bin",
      exec: async (cmd, args) => {
        executed.push([cmd, ...args].join(" "))
        return { stdout: "", stderr: "" }
      },
    })
    assert.deepEqual(executed, [
      "systemctl --user daemon-reload",
      "systemctl --user enable gots.service",
      "systemctl --user restart gots.service",
    ])
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("service manager: Linux status reports a stopped or missing unit instead of failing", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-status-"))
  const options = {
    platform: "linux",
    userHome,
    home: path.join(userHome, ".gots"),
    port: 8765,
    nodePath: "/usr/bin/node",
    entryPath: "/opt/gots/dist/main.js",
    user: "alice",
    envPath: "/usr/bin",
  }
  try {
    const missing = await runServiceCommand("status", {
      ...options,
      exec: async () => {
        throw new Error("status must not shell out for a unit that is not installed")
      },
    })
    assert.equal(missing.ok, true)
    assert.match(missing.message, /not installed/)

    await runServiceCommand("install", {
      ...options,
      exec: async () => ({ stdout: "", stderr: "" }),
    })
    const stopped = await runServiceCommand("status", {
      ...options,
      exec: async (cmd, args) => {
        assert.deepEqual([cmd, ...args], ["systemctl", "--user", "is-active", "gots.service"])
        throw commandFailure(3, "inactive\n")
      },
    })
    assert.equal(stopped.ok, true)
    assert.equal(stopped.message, "gots.service is stopped (inactive).")

    const active = await runServiceCommand("status", {
      ...options,
      exec: async () => ({ stdout: "active\n", stderr: "" }),
    })
    assert.equal(active.message, "gots.service is active.")
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("service manager: macOS stop boots the KeepAlive job out and start bootstraps it", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-launchd-"))
  const plistPath = path.join(userHome, "Library", "LaunchAgents", "dev.hermesgots.cli.plist")
  const options = {
    platform: "darwin",
    userHome,
    home: path.join(userHome, ".gots"),
    port: 8765,
    nodePath: "/usr/local/bin/node",
    entryPath: "/opt/gots/dist/main.js",
    envPath: "/usr/bin",
    uid: 501,
  }
  // Simulates launchd: `print` and `bootout` succeed only while the job is loaded.
  let loaded = false
  let executed = []
  const launchd = async (cmd, args) => {
    executed.push([cmd, ...args].join(" "))
    const [sub] = args
    if (sub === "print") {
      if (!loaded) throw commandFailure(113)
      return { stdout: "\tstate = running\n\tpid = 4242\n", stderr: "" }
    }
    if (sub === "bootout") {
      if (!loaded) throw commandFailure(3)
      loaded = false
    }
    if (sub === "bootstrap") loaded = true
    return { stdout: "", stderr: "" }
  }
  try {
    await runServiceCommand("install", { ...options, exec: launchd })
    assert.deepEqual(executed, [
      "launchctl print gui/501/dev.hermesgots.cli",
      "launchctl enable gui/501/dev.hermesgots.cli",
      `launchctl bootstrap gui/501 ${plistPath}`,
    ])

    executed = []
    await runServiceCommand("install", { ...options, exec: launchd })
    assert.deepEqual(executed, [
      "launchctl print gui/501/dev.hermesgots.cli",
      "launchctl bootout gui/501/dev.hermesgots.cli",
      "launchctl enable gui/501/dev.hermesgots.cli",
      `launchctl bootstrap gui/501 ${plistPath}`,
    ])

    const running = await runServiceCommand("status", { ...options, exec: launchd })
    assert.equal(running.message, "dev.hermesgots.cli is loaded (running, pid 4242).")

    executed = []
    const stop = await runServiceCommand("stop", { ...options, exec: launchd })
    assert.equal(stop.message, "Stopped dev.hermesgots.cli.")
    assert.deepEqual(executed, ["launchctl bootout gui/501/dev.hermesgots.cli"])

    const stopped = await runServiceCommand("status", { ...options, exec: launchd })
    assert.equal(stopped.ok, true)
    assert.equal(stopped.message, "dev.hermesgots.cli is stopped (not loaded).")

    executed = []
    await runServiceCommand("start", { ...options, exec: launchd })
    assert.deepEqual(executed, [
      "launchctl print gui/501/dev.hermesgots.cli",
      `launchctl bootstrap gui/501 ${plistPath}`,
    ])

    executed = []
    await runServiceCommand("uninstall", { ...options, exec: launchd })
    assert.deepEqual(executed, ["launchctl bootout gui/501/dev.hermesgots.cli"])
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("service manager: macOS falls back to unload and load when bootout and bootstrap fail", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-launchd-legacy-"))
  const plistPath = path.join(userHome, "Library", "LaunchAgents", "dev.hermesgots.cli.plist")
  const options = {
    platform: "darwin",
    userHome,
    home: path.join(userHome, ".gots"),
    port: 8765,
    nodePath: "/usr/local/bin/node",
    entryPath: "/opt/gots/dist/main.js",
    envPath: "/usr/bin",
    uid: 501,
  }
  let executed = []
  const legacy = async (cmd, args) => {
    executed.push([cmd, ...args].join(" "))
    if (["bootout", "bootstrap", "print"].includes(args[0])) throw commandFailure(5)
    return { stdout: "", stderr: "" }
  }
  try {
    await runServiceCommand("install", { ...options, exec: legacy })
    assert.ok(executed.includes(`launchctl load -w ${plistPath}`))

    executed = []
    await runServiceCommand("stop", { ...options, exec: legacy })
    assert.deepEqual(executed, [
      "launchctl bootout gui/501/dev.hermesgots.cli",
      `launchctl unload ${plistPath}`,
    ])

    executed = []
    await runServiceCommand("start", { ...options, exec: legacy })
    assert.deepEqual(executed, [
      "launchctl print gui/501/dev.hermesgots.cli",
      `launchctl bootstrap gui/501 ${plistPath}`,
      `launchctl load -w ${plistPath}`,
    ])
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("doctor pairs with the Claude Code version the pinned Agent SDK declares", async () => {
  assert.equal(TESTED_CLAUDE_VERSION, "2.1.358")
  const cliPkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"))
  assert.equal(cliPkg.dependencies["@anthropic-ai/claude-agent-sdk"], "0.3.358")
  let sdkPkg = null
  try {
    sdkPkg = JSON.parse(
      await readFile(
        new URL("../node_modules/@anthropic-ai/claude-agent-sdk/package.json", import.meta.url),
        "utf8",
      ),
    )
  } catch {
    // Dependencies are not installed; the literal pins above still hold the pairing.
  }
  if (sdkPkg?.claudeCodeVersion) assert.equal(sdkPkg.claudeCodeVersion, TESTED_CLAUDE_VERSION)
})

test("doctor and status say a Claude config was found, never that Claude is signed in", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-claude-config-"))
  const home = path.join(userHome, ".gots")
  const detectAgents = async () => [
    { kind: "claude", path: "/usr/bin/claude", version: TESTED_CLAUDE_VERSION },
  ]
  const fetchFn = async () => new Response(JSON.stringify({ ok: true }), { status: 200 })
  const doctor = () =>
    runDoctor({
      home,
      userHome,
      port: 8765,
      nodeVersion: "22.23.5",
      detectAgents,
      checkGit: async () => "git version 2.43.0",
      fetchFn,
      env: {},
    })
  const status = async () =>
    formatStatus(
      await collectStatus({ home, userHome, port: 8765, detectAgents, fetchFn, env: {} }),
    )
  try {
    const missing = (await doctor()).checks.find((c) => c.name === "claude_config")
    assert.equal(missing.level, "warn")
    assert.equal(missing.detail, "No Claude config found; run `claude` once to sign in.")
    assert.match(await status(), /No Claude config found; run `claude` once to sign in/)

    await writeFile(path.join(userHome, ".claude.json"), "{}")
    const found = (await doctor()).checks.find((c) => c.name === "claude_config")
    assert.equal(found.level, "ok")
    assert.equal(found.detail, "Claude config found (~/.claude.json).")
    const text = await status()
    assert.match(text, /claude: 2\.1\.358; Claude config found \(~\/\.claude\.json\)/)
    assert.doesNotMatch(text + formatDoctor(await doctor()), /signed in|credentials present/i)
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("a release tag must match cli/package.json and CLI_VERSION", async () => {
  const cliDir = fileURLToPath(new URL("..", import.meta.url))
  const versions = readReleaseVersions(cliDir)
  assert.equal(versions.sourceVersion, CLI_VERSION)
  assert.equal(versions.packageVersion, CLI_VERSION)
  assert.deepEqual(releaseVersionProblems({ tag: `cli-v${CLI_VERSION}`, ...versions }), [])
  assert.deepEqual(releaseVersionProblems(versions), [])
  assert.equal(releaseVersionProblems({ tag: "cli-v9.9.9", ...versions }).length, 1)
  assert.match(
    releaseVersionProblems({ packageVersion: "0.2.0", sourceVersion: "0.1.0" })[0],
    /CLI_VERSION 0\.1\.0 does not match/,
  )
})

test("the root prepare script builds nothing on Netlify", async () => {
  const script = fileURLToPath(new URL("../scripts/root-prepare.mjs", import.meta.url))
  const { stdout } = await execFileAsync(process.execPath, [script], {
    env: { ...process.env, NETLIFY: "true" },
  })
  assert.match(stdout, /Skipping the Gots CLI build on Netlify/)
})

test("a service installed with a widened bind carries GOTS_SERVE_HOST, and loopback adds no line", async () => {
  const unit = renderSystemdUnit({
    nodePath: "/usr/bin/node",
    entryPath: "/opt/gots/dist/main.js",
    port: 8765,
    home: "/home/alice/.gots",
    envPath: "/usr/bin",
    bindHost: "0.0.0.0",
  })
  assert.match(unit, /^Environment=GOTS_SERVE_HOST=0\.0\.0\.0$/m)
  assert.doesNotMatch(
    renderSystemdUnit({ nodePath: "n", entryPath: "e", port: 1, home: "/h" }),
    /GOTS_SERVE_HOST/,
  )
  // The default bind is what an absent variable already means, so the unit stays as it was.
  assert.doesNotMatch(
    renderSystemdUnit({
      nodePath: "n",
      entryPath: "e",
      port: 1,
      home: "/h",
      bindHost: "127.0.0.1",
    }),
    /GOTS_SERVE_HOST/,
  )

  const plist = renderLaunchdPlist({
    nodePath: "/usr/local/bin/node",
    entryPath: "/opt/gots/dist/main.js",
    port: 8765,
    home: "/Users/alice/.gots",
    logDir: "/Users/alice/.gots/logs",
    bindHost: "0.0.0.0",
  })
  assert.match(plist, /<key>GOTS_SERVE_HOST<\/key>\s*<string>0\.0\.0\.0<\/string>/)

  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-bind-"))
  try {
    await runServiceCommand("install", {
      platform: "linux",
      userHome,
      home: path.join(userHome, ".gots"),
      port: 8765,
      nodePath: "/usr/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      bindHost: "0.0.0.0",
      exec: async () => ({ stdout: "", stderr: "" }),
    })
    const installed = await readFile(
      path.join(userHome, ".config", "systemd", "user", "gots.service"),
      "utf8",
    )
    assert.match(installed, /^Environment=GOTS_SERVE_HOST=0\.0\.0\.0$/m)
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("a service install refuses a bind that is not an address, and writes no unit", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-badbind-"))
  const unitPath = path.join(userHome, ".config", "systemd", "user", "gots.service")
  try {
    const refused = await runServiceCommand("install", {
      platform: "linux",
      userHome,
      home: path.join(userHome, ".gots"),
      port: 8765,
      nodePath: "/usr/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      bindHost: "my-machine.ts.net",
      exec: async () => ({ stdout: "", stderr: "" }),
    })
    assert.equal(refused.ok, false)
    assert.match(refused.message, /GOTS_SERVE_HOST must be an IP address/)
    assert.equal(
      await stat(unitPath).catch(() => null),
      null,
      "a unit that could never start must not be written",
    )
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("the bind an installed service carries is read back from the unit and the plist", async () => {
  const userHome = await mkdtemp(path.join(os.tmpdir(), "gots-cli-readbind-"))
  try {
    // Nothing installed is not an error, it is loopback.
    assert.equal(await installedBindHost({ platform: "linux", userHome }), undefined)

    await runServiceCommand("install", {
      platform: "linux",
      userHome,
      home: path.join(userHome, ".gots"),
      port: 8765,
      nodePath: "/usr/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      bindHost: "0.0.0.0",
      exec: async () => ({ stdout: "", stderr: "" }),
    })
    assert.equal(await installedBindHost({ platform: "linux", userHome }), "0.0.0.0")

    await runServiceCommand("install", {
      platform: "darwin",
      userHome,
      home: path.join(userHome, ".gots"),
      port: 8765,
      nodePath: "/usr/bin/node",
      entryPath: "/opt/gots/dist/main.js",
      bindHost: "192.168.1.5",
      uid: 501,
      exec: async () => ({ stdout: "", stderr: "" }),
    })
    assert.equal(await installedBindHost({ platform: "darwin", userHome }), "192.168.1.5")
  } finally {
    await rm(userHome, { recursive: true, force: true })
  }
})

test("status names the address the service binds, not a constant", async () => {
  const report = {
    hostUrl: null,
    serviceHealthy: true,
    port: 8765,
    host: "0.0.0.0",
    agents: [],
    liveRuns: 0,
    nextRoutine: null,
  }
  assert.match(formatStatus(report), /^Service: running \(healthy\) on 0\.0\.0\.0:8765$/m)
})
