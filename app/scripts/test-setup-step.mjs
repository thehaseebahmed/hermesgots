/** Where setup opens for what this device already knows. */
import assert from "node:assert/strict"
import test from "node:test"

import { setupFlow, setupStep } from "../src/lib/setup-step.ts"

const syncServer = { url: "https://hermes.example", key: "secret", group: "group-1" }

test("a device with no sync server opens on welcome", () => {
  assert.equal(setupStep({ syncServer: null, bots: 0 }), "welcome")
  assert.equal(setupStep({ syncServer: null, bots: 2 }), "welcome")
})

test("a bot that already wears a face skips the Make it yours step", () => {
  assert.deepEqual(setupFlow(false), ["welcome", "link", "found", "meet"])
  assert.deepEqual(setupFlow(true), ["welcome", "link", "found"])
})

test("a linked sync server links a bot, or shows the ones it has", () => {
  assert.equal(setupStep({ syncServer, bots: 0 }), "link")
  assert.equal(setupStep({ syncServer, bots: 2 }), "found")
})
