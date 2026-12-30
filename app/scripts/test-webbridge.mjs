/** WebBridge's record as the Browser page reads it: unreadable answers fall back to built-in. */
import assert from "node:assert/strict"
import test from "node:test"

import { daemonLine, modeShort, usesChrome, webBridgeRecord } from "../src/lib/webbridge.ts"

test("an answer nobody can read is the built-in browser at the default address", () => {
  const record = webBridgeRecord({ mode: "chrome?", status: { state: "odd" } })
  assert.equal(record.mode, "builtin")
  assert.equal(record.url, "http://127.0.0.1:10086")
  assert.equal(record.status.state, "unknown")
  assert.equal(usesChrome(record.mode), false)
})

test("a write that didn't ask the daemon keeps the last status", () => {
  const last = { state: "ready", version: "1.2", update: false }
  const record = webBridgeRecord({ mode: "alongside", url: "http://pc:1", status: null }, last)
  assert.deepEqual(record.status, last)
  assert.equal(record.url, "http://pc:1")
  assert.equal(modeShort(record.mode), "Your Chrome and built-in")
})

test("the daemon's state reads in plain words", () => {
  assert.equal(daemonLine("ready", "1.2"), "Connected, 1.2")
  assert.equal(daemonLine("daemon_down", null), "WebBridge isn’t running on your computer")
})
