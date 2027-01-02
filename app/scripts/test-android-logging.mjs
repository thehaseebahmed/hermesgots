/**
 * Capacitor prints every plugin result to logcat in a debug build, and testers and the `latest`
 * download get debug builds. A `gots://link` result carries the host's key or a one-use code.
 */
import assert from "node:assert/strict"
import test from "node:test"

import config from "../capacitor.config.ts"

test("the Android app prints no plugin result to the device's log", () => {
  assert.equal(config.android.loggingBehavior ?? config.loggingBehavior, "none")
})
