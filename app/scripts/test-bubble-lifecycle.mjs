/**
 * The Bubble's lifecycle wiring across the page, the plugin and the Android sources: the checks a
 * pure rule test cannot see, such as the manifest's service types and the boot receiver.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
const manifest = read("android/app/src/main/AndroidManifest.xml")
const service = read("android/app/src/main/java/dev/hermesgots/BubbleService.kt")
const engine = read("android/app/src/main/java/dev/hermesgots/TakeEngine.kt")
const accessibility = read("android/app/src/main/java/dev/hermesgots/GotsAccessibilityService.kt")

test("the idle Bubble starts as specialUse and adds the microphone only from the foreground", () => {
  assert.match(manifest, /android:foregroundServiceType="specialUse\|microphone"/)
  assert.match(manifest, /PROPERTY_SPECIAL_USE_FGS_SUBTYPE/)
  assert.match(manifest, /FOREGROUND_SERVICE_SPECIAL_USE/)
  assert.match(service, /BubbleRules\.plan\(action\)/)
})

test("the setup asks Android for the battery exemption", () => {
  assert.match(manifest, /REQUEST_IGNORE_BATTERY_OPTIMIZATIONS/)
  const plugin = read("android/app/src/main/java/dev/hermesgots/BubblePlugin.kt")
  assert.match(plugin, /\.put\("battery", ignoringBatteryOptimizations\(\)\)/)
  assert.match(plugin, /fun openBattery\(call: PluginCall\)/)
})

test("a boot receiver and the app opening restore the Bubble", () => {
  assert.match(manifest, /android\.intent\.action\.BOOT_COMPLETED/)
  assert.match(manifest, /android\.intent\.action\.MY_PACKAGE_REPLACED/)
  assert.match(manifest, /BubbleBootReceiver/)
  assert.match(manifest, /RECEIVE_BOOT_COMPLETED/)
  const boot = read("android/app/src/main/java/dev/hermesgots/BubbleBootReceiver.kt")
  assert.match(boot, /BubbleRules\.restoresAtBoot\(/)
  assert.match(boot, /BubbleService\.boot\(context\)/)
  const plugin = read("android/app/src/main/java/dev/hermesgots/BubblePlugin.kt")
  assert.match(plugin, /fun ensure\(call: PluginCall\)/)
  assert.match(plugin, /BubbleRules\.reconciles\(/)
  assert.match(plugin, /\.put\("running"/)
  const bubble = read("src/lib/bubble.ts")
  assert.match(bubble, /export async function ensureBubble\(\)/)
  assert.match(bubble, /void ensureBubble\(\)/)
  assert.match(bubble, /onAppReturn\(\(\) => void ensureBubble\(\)\)/)
})

test("a take tapped after a boot start adds the microphone type", () => {
  assert.match(service, /BubbleRules\.takeNeedsMicrophone\(micReady\) && !addMicType\(\)/)
  assert.match(service, /Open Gots once to turn the microphone on\./)
})

test("a lost accessibility binding hides the mark without turning the Bubble off", () => {
  assert.match(accessibility, /BubbleService\.accessibility\(false\)/)
  assert.equal(/private fun quit\(\)/.test(service), false)
})

test("the Smart Cleanup switch is mirrored to the phone and gates native Smart cleanup", () => {
  const bubble = read("src/lib/bubble.ts")
  assert.match(bubble, /export async function setBubbleSmartCleanup\(on: boolean\)/)
  assert.match(bubble, /Bubble\.setSmartCleanup\(\{ on \}\)/)
  assert.match(bubble, /void setBubbleSmartCleanup\(smartCleanup\)/)
  const plugin = read("android/app/src/main/java/dev/hermesgots/BubblePlugin.kt")
  assert.match(plugin, /fun setSmartCleanup\(call: PluginCall\)/)
  assert.match(plugin, /BubbleConfig\.setSmartCleanup\(context, on\)/)
  const config = read("android/app/src/main/java/dev/hermesgots/BubbleConfig.kt")
  assert.match(config, /private const val SMART_CLEANUP = "smartCleanup"/)
  assert.match(config, /fun smartCleanup\(context: Context\)/)
  assert.match(config, /fun setSmartCleanup\(context: Context, on: Boolean\)/)
  const store = read("android/app/src/main/java/dev/hermesgots/LocalModelStore.kt")
  assert.match(store, /LocalSttModels\.cleanupMode\(/)
  assert.match(store, /BubbleConfig\.smartCleanup\(context\)/)
  assert.match(engine, /LocalModelStore\.cleanup\(context\) == "smart"/)
})

test("Developer's Smart model is mirrored to the phone, which drops the engine it leaves", () => {
  const bubble = read("src/lib/bubble.ts")
  assert.match(bubble, /void setDeviceSmartEngine\(engine\)/)
  const bridge = read("src/lib/local-model-bridge.ts")
  assert.match(bridge, /\.setSmartEngine\(\{ engine \}\)/)
  const plugin = read("android/app/src/main/java/dev/hermesgots/LocalSttPlugin.kt")
  assert.match(plugin, /fun setSmartEngine\(call: PluginCall\)/)
  assert.match(plugin, /LocalModelStore\.setSmartEngine\(context, engine\)/)
  const store = read("android/app/src/main/java/dev/hermesgots/LocalModelStore.kt")
  assert.match(store, /BubbleConfig\.setSmartEngine\(context, id\)/)
  assert.match(store, /LocalSmartEngine\.closeUnless\(/)
  const config = read("android/app/src/main/java/dev/hermesgots/BubbleConfig.kt")
  assert.match(config, /private const val SMART_ENGINE = "smartEngine"/)
  assert.match(config, /fun setSmartEngine\(context: Context, id: String\)/)
})

test("the Mac takes Developer's Smart model through the same mirror as the phone", () => {
  const bridge = read("src/lib/local-model-bridge.ts")
  assert.match(bridge, /if \(isDesktop\(\)\) return setDesktopSmartEngine\(engine\)/)
  const command = /dictation_set_smart_engine/
  assert.match(read("src/lib/desktop-dictation.ts"), command)
  assert.match(read("src-tauri/src/dictation.rs"), command)
  assert.match(read("src-tauri/src/lib.rs"), command)
})
