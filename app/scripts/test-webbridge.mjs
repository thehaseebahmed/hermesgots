/**
 * The bot's Kimi WebBridge record as the host answers it: a mode it doesn't know is the built-in
 * browser, and an empty address is the daemon's default one.
 */
import assert from "node:assert/strict"
import { register } from "node:module"
import test from "node:test"

register("./component-loader.mjs", import.meta.url)
const { WEBBRIDGE_DEFAULT_URL, webBridgeRecord } = await import("../src/lib/hermes.ts")

test("a whole answer reads as it was sent", () => {
  const record = webBridgeRecord({
    mode: "alongside",
    url: "https://pc.example.ts.net",
    scripts: true,
    default_url: "http://127.0.0.1:10086",
    status: { state: "no_extension", version: "v2.0.21", update: true },
  })
  assert.deepEqual(record, {
    mode: "alongside",
    url: "https://pc.example.ts.net",
    scripts: true,
    defaultUrl: "http://127.0.0.1:10086",
    status: { state: "no_extension", version: "v2.0.21", update: true },
  })
})

test("an unknown mode is the built-in browser, so a bot never loses its tools to a typo", () => {
  assert.equal(webBridgeRecord({ mode: "both" }).mode, "builtin")
  assert.equal(webBridgeRecord(null).mode, "builtin")
})

test("an empty address is the default, and an unknown state is unknown", () => {
  const record = webBridgeRecord({ url: "", status: { state: "melted" } })
  assert.equal(record.url, WEBBRIDGE_DEFAULT_URL)
  assert.equal(record.status.state, "unknown")
  assert.equal(record.scripts, false, "page scripts are off unless the host says on")
})

test("a status the host didn't ask for keeps the last one, and with none it is unknown", () => {
  const last = { state: "ready", version: "v2.0.21", update: false }
  const kept = webBridgeRecord({ mode: "webbridge", scripts: true, status: null }, last)
  assert.deepEqual(kept.status, last)
  assert.equal(kept.scripts, true, "and the rest reads as sent")
  assert.equal(webBridgeRecord({ mode: "builtin", status: null }).status.state, "unknown")
})
