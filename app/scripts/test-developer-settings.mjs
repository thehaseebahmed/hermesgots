/** The developer-settings rules: off until five quick taps unlock them, and each feature off until both keys are on. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  DEVELOPER_TAPS,
  DEVELOPER_TAP_WINDOW_MS,
  agentKindAllowed,
  composerModelPickerShown,
  developerShown,
  kimiWebBridgeShown,
  openaiAnthropicAgentsShown,
  smartCleanupShown,
  workflowsShown,
  tapUnlock,
} from "../src/lib/developer-settings.ts"

test("developer settings are off on a fresh device and on while stored on", () => {
  for (const settings of [undefined, null, {}, { developer: false }, { smartCleanup: true }]) {
    assert.equal(developerShown(settings), false, "no developer key stays off")
  }
  assert.equal(developerShown({ developer: true }), true)
  assert.equal(developerShown({ developer: true, smartCleanup: false }), true)
})

test("Smart Cleanup is off by default and needs both Developer and its own switch", () => {
  for (const settings of [
    undefined,
    null,
    {},
    { developer: true },
    { developer: true, smartCleanup: false },
    { developer: false, smartCleanup: true },
    { smartCleanup: true },
  ]) {
    assert.equal(smartCleanupShown(settings), false)
  }
  assert.equal(smartCleanupShown({ developer: true, smartCleanup: true }), true)
})

test("the Model selector is off by default and needs both Developer and its own switch", () => {
  for (const settings of [
    undefined,
    null,
    {},
    { developer: true },
    { developer: true, composerModelPicker: false },
    { developer: false, composerModelPicker: true },
    { composerModelPicker: true },
  ]) {
    assert.equal(composerModelPickerShown(settings), false)
  }
  assert.equal(composerModelPickerShown({ developer: true, composerModelPicker: true }), true)
})

test("OpenAI and Anthropic agents are off by default and need both Developer and their own switch", () => {
  for (const settings of [
    undefined,
    null,
    {},
    { developer: true },
    { developer: true, openaiAnthropicAgents: false },
    { developer: false, openaiAnthropicAgents: true },
    { openaiAnthropicAgents: true },
  ]) {
    assert.equal(openaiAnthropicAgentsShown(settings), false)
  }
  assert.equal(openaiAnthropicAgentsShown({ developer: true, openaiAnthropicAgents: true }), true)
})

test("Kimi WebBridge is off by default and needs both Developer and its own switch", () => {
  for (const settings of [undefined, {}, { developer: true }, { kimiWebBridge: true }])
    assert.equal(kimiWebBridgeShown(settings), false)
  assert.equal(kimiWebBridgeShown({ developer: true, kimiWebBridge: true }), true)
})

test("Workflows is a Labs flag, off by default and needing both Developer and its own switch", () => {
  for (const settings of [undefined, null, {}, { developer: true }, { workflows: false }, { workflows: true }, { developer: false, workflows: true }])
    assert.equal(workflowsShown(settings), false)
  assert.equal(workflowsShown({ developer: true, workflows: true }), true)
})

test("A2A and MCP kinds always show, while OpenAI and Anthropic kinds need the switch", () => {
  for (const kind of ["a2a", "mcp"]) {
    assert.equal(agentKindAllowed(kind, false), true, `${kind} stays shown while off`)
    assert.equal(agentKindAllowed(kind, true), true, `${kind} stays shown while on`)
  }
  for (const kind of ["anthropic", "openai"]) {
    assert.equal(agentKindAllowed(kind, false), false, `${kind} stays hidden while off`)
    assert.equal(agentKindAllowed(kind, true), true, `${kind} shows while on`)
  }
})

test("five taps inside the window unlock Developer, and slow taps do not", () => {
  assert.equal(DEVELOPER_TAPS, 5)
  assert.equal(DEVELOPER_TAP_WINDOW_MS, 2_000)
  let state = { taps: [], unlock: false }
  for (let tap = 0; tap < 5; tap++) state = tapUnlock(state.taps, 100 + tap * 100)
  assert.equal(state.unlock, true, "five quick taps unlock")
  assert.deepEqual(state.taps, [], "the count starts again after unlocking")

  let slow = { taps: [], unlock: false }
  for (let tap = 0; tap < 6; tap++) slow = tapUnlock(slow.taps, tap * 600)
  assert.equal(slow.unlock, false, "a tap older than the window falls out")
  assert.equal(slow.taps.length, 4, "only the taps still inside the window are kept")

  const first = tapUnlock([], 0)
  assert.deepEqual(first, { taps: [0], unlock: false })
  const boundary = tapUnlock([0, 500, 1000, 1500], 2_000)
  assert.equal(boundary.unlock, false, "a tap exactly one window old has expired")
  assert.deepEqual(boundary.taps, [500, 1000, 1500, 2_000])
})
