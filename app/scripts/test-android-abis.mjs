/**
 * The installable APK carries arm64-v8a only (ADR 0351): onnxruntime-android alone adds about
 * 72 MB across every ABI. The widget-drawing emulator runs x86_64, so its job asks for that ABI
 * through ANDROID_ABIS rather than the build carrying every ABI for everyone.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const BUILD = new URL("../android/app/build.gradle", import.meta.url)
const WORKFLOW = new URL("../../.github/workflows/android.yml", import.meta.url)

test("the APK defaults to arm64-v8a and lets ANDROID_ABIS pick another", () => {
  const build = readFileSync(BUILD, "utf8")
  assert.match(
    build,
    /abiFilters\.addAll\(\(System\.getenv\("ANDROID_ABIS"\) \?: "arm64-v8a"\)/,
    "the default ABI is arm64-v8a, overridable for an emulator build",
  )
})

test("the widget-drawing emulator asks for its x86_64 ABI", () => {
  const workflow = readFileSync(WORKFLOW, "utf8")
  const start = workflow.indexOf("  widget-drawing:")
  assert.ok(start >= 0, "the widget-drawing job exists")
  assert.match(
    workflow.slice(start),
    /ANDROID_ABIS:\s*x86_64/,
    "the x86_64 emulator job keeps an ABI it can install",
  )
})
