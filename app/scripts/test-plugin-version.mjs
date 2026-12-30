import assert from "node:assert/strict"
import test from "node:test"

import { MIN_PLUGIN_VERSION, pluginOutdated } from "../src/lib/plugin-version.ts"
import { compareVersions, versionParts } from "../src/lib/version-compare.ts"

test("versions compare by their numbers, and a prerelease sits below its release", () => {
  assert.deepEqual(versionParts("v1.2.3-beta.1"), [1, 2, 3])
  assert.equal(versionParts("1.2"), null)
  assert.equal(versionParts("1.2.3.4"), null)
  assert.equal(compareVersions("0.10.0", "0.9.9"), 1)
  assert.equal(compareVersions("0.141.0", "0.141.0"), 0)
  assert.equal(compareVersions("0.141.0-beta", "0.141.0"), -1)
  assert.equal(compareVersions("1.0.0-alpha.2", "1.0.0-alpha.10"), -1)
  assert.equal(compareVersions("1.0.0-alpha", "1.0.0-1"), 1)
  assert.equal(compareVersions("1.0.0-alpha", "1.0.0-alpha.1"), -1)
  assert.equal(compareVersions("nope", "1.0.0"), null)
})

test("a Gots CLI host runs no plugin, so no plugin version reads as out of date", () => {
  assert.equal(pluginOutdated("0.1.0", "claude"), false)
  assert.equal(pluginOutdated("0.1.0", "codex"), false)
  assert.equal(pluginOutdated("0.1.0"), true, "a Hermes host still reads below the floor")
})

test("a plugin below the floor is out of date; a prerelease of the floor, or an unknown one, isn't", () => {
  assert.equal(pluginOutdated("0.140.9"), true)
  assert.equal(pluginOutdated(MIN_PLUGIN_VERSION), false)
  assert.equal(pluginOutdated(`${MIN_PLUGIN_VERSION}-rc.1`), false)
  assert.equal(pluginOutdated("0.200.0"), false)
  assert.equal(pluginOutdated(undefined), false)
  assert.equal(pluginOutdated("dev"), false)
})

test("the published version is read off the manifest, and only a newer one is an update", async () => {
  const { manifestVersion, updateAvailable } = await import("../src/lib/plugin-release.ts")
  assert.equal(
    manifestVersion('name: gots\nversion: "0.162.0"\nrequires_hermes: ">=0.22.5"\n'),
    "0.162.0",
  )
  assert.equal(manifestVersion("version: 0.162.0 # stamp\n"), "0.162.0")
  assert.equal(manifestVersion("name: gots\n"), undefined)
  assert.equal(updateAvailable("0.161.0", "0.162.0"), true)
  assert.equal(updateAvailable("0.162.0", "0.162.0"), false)
  assert.equal(updateAvailable("0.163.0", "0.162.0"), false)
  assert.equal(updateAvailable("0.161.0", undefined), false)
  assert.equal(updateAvailable(undefined, "0.162.0"), false)
})

test("a Gots CLI host's newest version is read off its package manifest", async () => {
  const { CLI_MANIFEST_URL, packageVersion } = await import("../src/lib/plugin-release.ts")
  assert.equal(packageVersion('{"name":"@hermesgots/cli","version":"0.2.0"}'), "0.2.0")
  assert.equal(packageVersion('{"version":" 0.2.0 "}'), "0.2.0")
  assert.equal(packageVersion('{"name":"@hermesgots/cli"}'), undefined)
  assert.equal(packageVersion("not json"), undefined)
  assert.equal(packageVersion(""), undefined)
  assert.match(CLI_MANIFEST_URL, /hermesgots\/main\/cli\/package\.json$/)
})
