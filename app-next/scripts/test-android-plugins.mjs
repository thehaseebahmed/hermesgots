/**
 * Every Capacitor plugin in the Android app is registered in MainActivity: without that line
 * Capacitor never puts the plugin on the bridge, so the page's calls fail as if the phone could not
 * do it at all.
 */
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import test from "node:test"

const PLUGINS = new URL("../android/app/src/main/java/dev/hermesgots/", import.meta.url)
const MAIN = new URL(
  "../android/app/src/main/java/dev/hermesgots/MainActivity.java",
  import.meta.url,
)

test("every local Capacitor plugin is registered in MainActivity", () => {
  const registered = readFileSync(MAIN, "utf8")
  const plugins = readdirSync(PLUGINS).filter((name) => {
    if (!/\.(kt|java)$/.test(name)) return false
    return readFileSync(new URL(name, PLUGINS), "utf8").includes("@CapacitorPlugin")
  })
  assert.ok(plugins.length > 0, "the app has local plugins")
  for (const file of plugins) {
    const className = file.replace(/\.(kt|java)$/, "")
    assert.match(
      registered,
      new RegExp(`registerPlugin\\(${className}\\.class\\)`),
      `${className} must be registered in MainActivity so the page can reach it`,
    )
  }
})

test("an Android plugin launches ACTION_CREATE_DOCUMENT and MainActivity registers it", () => {
  const registered = readFileSync(MAIN, "utf8")
  const savers = readdirSync(PLUGINS).filter((name) => {
    if (!/\.(kt|java)$/.test(name)) return false
    return readFileSync(new URL(name, PLUGINS), "utf8").includes("ACTION_CREATE_DOCUMENT")
  })
  assert.ok(savers.length > 0, "a local plugin opens Android's own save picker")
  for (const file of savers) {
    const className = file.replace(/\.(kt|java)$/, "")
    assert.match(
      registered,
      new RegExp(`registerPlugin\\(${className}\\.class\\)`),
      `${className} must be registered in MainActivity so the page can reach it`,
    )
  }
})

test("the Android save plugin streams a web address into the chosen file", () => {
  const savers = readdirSync(PLUGINS).filter((name) => {
    if (!/\.(kt|java)$/.test(name)) return false
    return readFileSync(new URL(name, PLUGINS), "utf8").includes("ACTION_CREATE_DOCUMENT")
  })
  assert.ok(
    savers.some((name) => {
      const src = readFileSync(new URL(name, PLUGINS), "utf8")
      return src.includes("getInputStream") && src.includes("isWebAddress")
    }),
    "the save plugin copies a web address's bytes into the chosen file",
  )
})

test("Android's predictive back callback is opted in and sends progress, cancel and commit", () => {
  const manifest = readFileSync(
    new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url),
    "utf8",
  )
  assert.match(manifest, /android:enableOnBackInvokedCallback="true"/, "the app opts in")
  const plugin = readFileSync(new URL("PredictiveBackPlugin.kt", PLUGINS), "utf8")
  assert.match(plugin, /handleOnBackStarted/, "progress starts with the gesture")
  assert.match(plugin, /handleOnBackProgressed/, "progress follows the finger")
  assert.match(plugin, /handleOnBackCancelled/, "a cancelled gesture clears the sheet")
  assert.match(plugin, /handleOnBackPressed/, "the committed press answers the back")
  assert.match(plugin, /notifyListeners\("commit"/, "and hands the commit to the page")
})
