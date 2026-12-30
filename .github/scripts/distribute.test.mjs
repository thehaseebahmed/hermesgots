//   node --test .github/scripts/distribute.test.mjs      (from the repository root)
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { after, describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { workflows } from "./workflows.mjs"

const SCRIPT = fileURLToPath(new URL("./distribute.sh", import.meta.url))

/** The app id the project's `google-services.json` carries for `dev.hermesgots`. */
const APP_ID = "1:1234567890:android:0f1e2d3c4b5a"

/** A service account key, as the secret carries it: the JSON the tool reads, and its base64. */
const SERVICE_ACCOUNT = JSON.stringify({
  type: "service_account",
  client_email: "gots@hermesgots.iam.gserviceaccount.com",
  private_key: "not a real key",
})

/** The value a recorded argv carries for a flag: asserted present, so a missing flag names itself. */
function option(argv, flag) {
  const at = argv.indexOf(flag)
  assert.ok(at >= 0, `no ${flag} in ${JSON.stringify(argv)}`)
  return argv[at + 1]
}

const worlds = []
after(() => {
  for (const dir of worlds) rmSync(dir, { recursive: true, force: true })
})

/**
 * The base a run's world goes in: a directory its stub `npx` can be executed from, since the stub runs
 * through `PATH`. Memoised, because the answer cannot change mid-run. A sandbox whose `/tmp` is noexec
 * is not a broken test, so the last resort is the repository's own git directory: the checkout is
 * executable by definition, and scratch there never appears in `git status`.
 */
let base
function scratchBase() {
  if (base) return base
  const tried = []
  const gitDir = execFileSync("git", ["rev-parse", "--git-dir"], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    encoding: "utf8",
  }).trim()
  for (const dir of [process.env.RUNNER_TEMP, tmpdir(), join(gitDir, "distribute-test")]) {
    if (!dir) continue
    const probe = join(dir, `probe-${process.pid}`)
    try {
      mkdirSync(dir, { recursive: true })
      writeFileSync(probe, "#!/bin/sh\nexit 0\n")
      chmodSync(probe, 0o755)
      execFileSync(probe)
      base = dir
      return base
    } catch {
      tried.push(dir)
    } finally {
      rmSync(probe, { force: true })
    }
  }
  throw new Error(`no exec-capable directory for the stub (tried ${tried.join(", ")})`)
}

/**
 * A run's world: a stub `npx` first on `PATH` that records its argv and copies the key it was handed,
 * an APK, a notes file and the app's `google-services.json` — all in a directory of their own, so no
 * run reaches the network. `RUNNER_TEMP` is a directory of its own inside that one, so what the script
 * leaves behind is everything read there, not a prefix this test has to know. `googleServices` is
 * `valid`, `broken` (text that is not JSON, as a mangled secret arrives) or `absent`; the stub's own
 * `NPX_SLEEP` makes the tool slow enough to cancel a run mid-way.
 */
function world({ googleServices = "valid", serviceAccount = SERVICE_ACCOUNT, npxStatus = 0 } = {}) {
  const dir = mkdtempSync(join(scratchBase(), "distribute-"))
  worlds.push(dir)
  const temp = join(dir, "runner-temp")
  const bin = join(dir, "bin")
  mkdirSync(temp)
  mkdirSync(bin)
  const argv = join(dir, "npx-argv.txt")
  const key = join(dir, "npx-key.json")
  writeFileSync(
    join(bin, "npx"),
    [
      "#!/usr/bin/env bash",
      'printf \'%s\\n\' "$@" > "$NPX_ARGV"',
      'cp "$GOOGLE_APPLICATION_CREDENTIALS" "$NPX_KEY" 2>/dev/null || true',
      'if [ -n "${NPX_SLEEP:-}" ]; then sleep "$NPX_SLEEP"; fi',
      'exit "${NPX_STATUS:-0}"',
      "",
    ].join("\n"),
  )
  chmodSync(join(bin, "npx"), 0o755)

  const apk = join(dir, "app-debug.apk")
  writeFileSync(apk, "not really an APK")
  const notes = join(dir, "release-notes.txt")
  writeFileSync(notes, "0.2.0 (main)\n")

  if (googleServices !== "absent") {
    mkdirSync(join(dir, "android/app"), { recursive: true })
    writeFileSync(
      join(dir, "android/app/google-services.json"),
      googleServices === "broken"
        ? '{"client": ['
        : JSON.stringify({
            client: [
              {
                client_info: {
                  android_client_info: { package_name: "dev.something.else" },
                  mobilesdk_app_id: "1:1:android:other",
                },
              },
              {
                client_info: {
                  android_client_info: { package_name: "dev.hermesgots" },
                  mobilesdk_app_id: APP_ID,
                },
              },
            ],
          }),
    )
  }

  // Only what a run is given is set: every name the step's `env:` supplies is a secret or a variable a
  // caller may have exported, and a test must not inherit one.
  const env = {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    HOME: process.env.HOME,
    RUNNER_TEMP: temp,
    NPX_ARGV: argv,
    NPX_KEY: key,
    NPX_STATUS: String(npxStatus),
    FIREBASE_SERVICE_ACCOUNT: serviceAccount,
  }

  const run = (args, vars = {}) => {
    let failure
    let stdout = ""
    let stderr = ""
    try {
      stdout = execFileSync("bash", [SCRIPT, ...args], {
        cwd: dir,
        env: { ...env, ...vars },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      })
    } catch (error) {
      failure = error
      stdout = String(error.stdout ?? "")
      stderr = String(error.stderr ?? "")
    }
    return {
      failure,
      stdout,
      said: `${stdout}${stderr}`,
      argv: existsSync(argv) ? readFileSync(argv, "utf8").split("\n").filter(Boolean) : null,
      key: existsSync(key) ? readFileSync(key, "utf8") : null,
      leftBehind: readdirSync(temp),
    }
  }

  const distribute = (vars) => run(["--apk", apk, "--groups", "testers", "--notes", notes], vars)

  return { apk, notes, env, dir, temp, run, distribute }
}

describe("distributing an APK", () => {
  it("refuses a run that names no group, even when the variable names one", () => {
    // The merge's default belongs to android.yml's `env:`, and a release passes its own group. A
    // fallback here would be a second owner of the same rule, so the flag is required.
    const { apk, notes, run } = world()
    const absent = run(["--apk", apk, "--notes", notes], { FIREBASE_TESTER_GROUPS: "beta" })
    assert.equal(absent.failure?.status, 2)
    assert.match(absent.said, /--groups/)
    assert.equal(absent.argv, null, "the tool was never invoked")
  })

  it("takes the group from the flag alone", () => {
    const { apk, notes, run } = world()
    const named = run(["--apk", apk, "--groups", "beta", "--notes", notes], {
      FIREBASE_TESTER_GROUPS: "gamma",
    })
    assert.equal(named.failure, undefined)
    assert.equal(option(named.argv, "--groups"), "beta")
  })

  it("distributes nothing when the group is named but empty", () => {
    // A release with no group has nothing to say to anyone, and that is a green step: the job keeps
    // its APK and its release page, and a fork with no Firebase still releases. Decided before the app
    // id and the key are looked for, so a fork with neither still gets this far and stops here.
    const { apk, notes, run } = world({ googleServices: "absent", serviceAccount: "" })
    const empty = run(["--apk", apk, "--groups", "", "--notes", notes])
    assert.equal(empty.failure, undefined)
    assert.equal(empty.argv, null, "the tool was never invoked")
    assert.match(empty.stdout, /nothing to distribute/)
  })

  it("hands the APK and the notes to the pinned tool", () => {
    const { apk, notes, distribute } = world()
    const argv = distribute().argv
    assert.equal(argv[0], "--yes")
    assert.match(argv[1], /^firebase-tools@\d+\.\d+\.\d+$/)
    assert.equal(argv[2], "appdistribution:distribute")
    assert.equal(argv[3], apk)
    assert.equal(option(argv, "--release-notes-file"), notes)
  })

  it("takes the app id from google-services.json when FIREBASE_APP_ID is unset", () => {
    const { distribute } = world()
    assert.equal(option(distribute().argv, "--app"), APP_ID)
    assert.equal(
      option(distribute({ FIREBASE_APP_ID: "1:1:android:chosen" }).argv, "--app"),
      "1:1:android:chosen",
    )
  })

  it("says what to set, with jq's reason, when google-services.json can't be read", () => {
    const run = world({ googleServices: "broken" }).distribute()
    assert.equal(run.failure?.status, 1)
    assert.match(run.said, /FIREBASE_APP_ID/)
    assert.match(run.said, /jq/)
  })

  it("says what to set when there is no app id at all", () => {
    const run = world({ googleServices: "absent" }).distribute()
    assert.equal(run.failure?.status, 1)
    assert.match(run.said, /FIREBASE_APP_ID/)
  })

  it("decodes a base64 service account before handing it to the tool", () => {
    const encoded = Buffer.from(SERVICE_ACCOUNT).toString("base64")
    const run = world({ serviceAccount: encoded }).distribute()
    assert.equal(run.failure, undefined)
    assert.equal(JSON.parse(run.key).client_email, "gots@hermesgots.iam.gserviceaccount.com")
  })

  it("reads a secret that carries CRLF line endings", () => {
    const wrapped = Buffer.from(SERVICE_ACCOUNT)
      .toString("base64")
      .replace(/(.{60})/g, "$1\r\n")
    const run = world({ serviceAccount: wrapped }).distribute()
    assert.equal(run.failure, undefined, run.said)
    assert.equal(JSON.parse(run.key).client_email, "gots@hermesgots.iam.gserviceaccount.com")
  })

  it("says the secret is unset when it is empty, not that it is malformed", () => {
    // A fork that sets no key is a thing to set; a key that won't parse is a mistake to fix. The two
    // are told apart, so the first says what to set and never that the key is malformed.
    const run = world({ serviceAccount: "" }).distribute()
    assert.equal(run.failure?.status, 1)
    assert.match(run.said, /FIREBASE_SERVICE_ACCOUNT is unset/)
    assert.doesNotMatch(run.said, /is not a service account key/)
  })

  it("says the secret isn't a key when it is neither JSON nor base64", () => {
    const run = world({ serviceAccount: "not-a-key" }).distribute()
    assert.equal(run.failure?.status, 1)
    assert.match(run.said, /FIREBASE_SERVICE_ACCOUNT is not a service account key/)
  })

  it("says the secret isn't a key when its JSON has no client_email", () => {
    const run = world({ serviceAccount: '{"type": "authorized_user"}' }).distribute()
    assert.equal(run.failure?.status, 1)
    assert.match(run.said, /is not a service account key/)
  })

  it("leaves no service account key behind, whether it succeeded or failed", () => {
    // The key is written under `RUNNER_TEMP`, which a runner keeps across the steps of a job: a run
    // cancelled mid-step must not leave it there for the next one.
    const done = world()
    const ok = done.distribute()
    assert.equal(ok.failure, undefined)
    assert.deepEqual(ok.leftBehind, [])

    const failed = world({ npxStatus: 1 })
    const second = failed.distribute()
    assert.equal(second.failure?.status, 1)
    assert.deepEqual(second.leftBehind, [])
  })

  it("leaves no key behind when the job is cancelled mid-run", async () => {
    // A cancelled job never reaches the end of the script, so the key is removed by the trap or not
    // at all. The stub tool sleeps, so the key is on disk and the run is in the tool when it is killed.
    const { apk, notes, env, dir, temp } = world()
    const child = spawn("bash", [SCRIPT, "--apk", apk, "--groups", "testers", "--notes", notes], {
      cwd: dir,
      env: { ...env, NPX_SLEEP: "0.2" },
      stdio: "ignore",
    })
    const deadline = Date.now() + 5000
    while (readdirSync(temp).length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(readdirSync(temp).length, 1, "the key is written before the tool runs")
    child.kill("SIGTERM")
    await new Promise((resolve) => child.on("exit", resolve))
    assert.deepEqual(readdirSync(temp), [])
  })

  it("fails the step when the tool fails", () => {
    const run = world({ npxStatus: 1 }).distribute()
    assert.equal(run.failure?.status, 1)
    assert.ok(run.argv.length > 0, "the tool ran, and its failure is what fails the step")
  })
})

describe("the workflows that distribute", () => {
  const collect = workflows()

  it("hands its APK to the one script, never to firebase-tools itself", () => {
    for (const { name, code } of collect) {
      assert.doesNotMatch(
        code,
        /firebase-tools/,
        `${name} invokes firebase-tools itself: a second copy of the pinned call is a rule no test can drive`,
      )
    }
    const distributing = collect.filter(({ code }) => /distribute\.sh/.test(code))
    assert.ok(
      distributing.some(({ name }) => name === "android.yml"),
      "the merge channel no longer calls the distribution script",
    )
    assert.ok(
      distributing.some(({ name }) => name === "android-release.yml"),
      "the release channel no longer calls the distribution script",
    )
    // The property, not a roster: whoever reads a Firebase value has to hand the APK over somewhere,
    // so a third channel is covered the day it lands rather than when someone remembers to list it.
    for (const { name, code } of collect.filter(({ code }) =>
      /FIREBASE_APP_ID|FIREBASE_SERVICE_ACCOUNT/.test(code),
    )) {
      assert.match(code, /distribute\.sh/, `${name} reads a Firebase value but never distributes`)
    }
  })

  it("keeps the tester group's default in android.yml, the one place that owns it", () => {
    const android = collect.find(({ name }) => name === "android.yml")?.code ?? ""
    assert.match(android, /FIREBASE_TESTER_GROUPS: \$\{\{ vars\.FIREBASE_TESTER_GROUPS \|\| 'testers' \}\}/)
  })

  it("distributes a release whatever its group variable says", () => {
    // Unset is the script's green no-op, not a skipped step: a release whose distribution was skipped
    // is a step that never said whether it had anywhere to go. The app id is the variable, beside the
    // other Firebase values, so a fork that sets it instead of the optional secret still distributes.
    const release = collect.find(({ name }) => name === "android-release.yml")?.code ?? ""
    const step = release.split("- name: Distribute to the release testers")[1] ?? ""
    assert.doesNotMatch(step.split("run:")[0], /^\s+if:/m, "the release step is gated again")
    assert.doesNotMatch(release, /FIREBASE_RELEASE_TESTER_GROUPS !=/)
    assert.match(release, /FIREBASE_APP_ID: \$\{\{ vars\.FIREBASE_APP_ID \}\}/)
    assert.match(step, /--groups "\$FIREBASE_RELEASE_TESTER_GROUPS"/)
    // The binding is the whole path from "a variable is set" to "testers are reached": a renamed env
    // line passes every other assertion here, and the release then reaches nobody with one log line.
    assert.match(
      release,
      /FIREBASE_RELEASE_TESTER_GROUPS: \$\{\{ vars\.FIREBASE_RELEASE_TESTER_GROUPS \}\}/,
      "the release step's group variable is no longer bound to the repository variable",
    )
    assert.match(
      release,
      /FIREBASE_SERVICE_ACCOUNT: \$\{\{ secrets\.FIREBASE_SERVICE_ACCOUNT \}\}/,
      "the release job no longer hands the script its key",
    )
  })

  it("hands android.yml's merge step its APK, its group and its notes", () => {
    const android = collect.find(({ name }) => name === "android.yml")?.code ?? ""
    const step = android.split("- name: Distribute to testers with Firebase App Distribution")[1] ?? ""
    const run = step.split("run:")[1] ?? ""
    assert.match(run, /--apk /, "the merge step hands over no APK")
    assert.match(run, /--groups "\$FIREBASE_TESTER_GROUPS"/, "the merge step hands over no group")
    assert.match(run, /--notes "\$notes"/, "the merge step hands over no notes")
  })

  it("makes the release's distribution its last step", () => {
    // The ordering the file's comment claims: a wrong group must fail the run only after the APK is
    // kept and the release page exists, so a failed distribution leaves something to recover from.
    // A step placed after this one could fail that recovery instead.
    const release = collect.find(({ name }) => name === "android-release.yml")?.code ?? ""
    const at = release.indexOf("- name: Distribute to the release testers")
    assert.ok(at > 0, "the release no longer distributes at all")
    assert.doesNotMatch(
      release.slice(at),
      /^ {6}- /m,
      "a step follows the release's distribution, so it is no longer the job's last",
    )
  })
})
