/**
 * Settings › Dictation's Model row: the model name and chevron above the footer when Local
 * Transcription is on, the sheet that picks and manages models, and its copy on this build's one
 * speech model and Smart cleanup.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"

import { BubbleSettings } from "@/components/bubble-settings"
import { saveSettings } from "@/lib/device-settings"
import type { BubbleBridge } from "@/lib/bubble-bridge"
import type { BubbleState } from "@/lib/bubble-setup"
import type { LocalModelBridge } from "@/lib/local-model-bridge"
import type { LocalModelsState } from "@/lib/local-model"
import { db } from "@/lib/db"
import { click, find, mount, until } from "./component-kit"

afterEach(async () => {
  await db.profiles.clear()
  await db.settings.clear()
})

const ON: BubbleState = {
  enabled: true,
  running: true,
  localTranscription: true,
  microphone: true,
  overlay: true,
  accessibility: true,
  battery: true,
}

function fakeBubble(initial: BubbleState = ON) {
  const state = { ...initial }
  const bridge: BubbleBridge = {
    available: () => true,
    state: async () => ({ ...state }),
    frame: async () => undefined,
    setFrame: async () => undefined,
    setLocalTranscription: async (on: boolean) => {
      state.localTranscription = on
    },
    requestMicrophone: async () => state.microphone,
    enable: async () => {
      state.enabled = true
      return { started: true }
    },
    disable: async () => {
      state.enabled = false
    },
    openOverlay: async () => undefined,
    openAccessibility: async () => undefined,
    openBattery: async () => undefined,
    setBot: async () => undefined,
    onReturn: () => () => undefined,
  }
  return bridge
}

function fakeBridge(initial: LocalModelsState) {
  let state: LocalModelsState = structuredClone(initial)
  const calls: string[] = []
  const bridge: LocalModelBridge = {
    available: () => true,
    state: async () => structuredClone(state),
    download: async (id) => {
      calls.push(`download:${id}`)
      state = {
        ...state,
        models: state.models.map((one) => (one.id === id ? { id, phase: "ready" } : one)),
      }
    },
    remove: async (id) => {
      calls.push(`remove:${id}`)
      state = {
        ...state,
        models: state.models.map((one) => (one.id === id ? { id, phase: "missing" } : one)),
        cleanup: id === "smart" ? "normal" : state.cleanup,
      }
    },
    select: async (id) => {
      calls.push(`select:${id}`)
      state = { ...state, selected: id }
    },
    setCleanup: async (mode) => {
      calls.push(`cleanup:${mode}`)
      state = { ...state, cleanup: mode }
    },
    transcribe: async () => ({ text: "" }),
    clean: async (text: string) => ({ text }),
  }
  return { bridge, calls, state: () => state }
}

const MISSING: LocalModelsState = {
  recommended: "nano",
  selected: null,
  models: [
    { id: "nano", phase: "missing" },
    { id: "smart", phase: "missing" },
  ],
  cleanup: "normal",
}

const READY: LocalModelsState = {
  recommended: "nano",
  selected: "nano",
  models: [
    { id: "nano", phase: "ready" },
    { id: "smart", phase: "ready" },
  ],
  cleanup: "normal",
}

const button = (label: string) =>
  [...document.querySelectorAll("button")].find(
    (one) => one.getAttribute("aria-label") === label || one.textContent?.trim() === label,
  )

const row = () => document.querySelector('button[aria-label^="Model,"]')

test("only Cohere Transcribe 2 Nano and Smart are offered, with Cleanup always shown", async () => {
  await saveSettings({ developer: true })
  const models = fakeBridge(MISSING)
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws once the phone answers")
    const words = document.body.textContent ?? ""
    assert.match(words, /Local model for transcription/)
    assert.match(words, /Not selected/)
    assert.equal(words.includes("Fluid Speech Pro"), false)
    assert.equal(words.includes("Peel"), false)
    assert.equal(words.includes("Bot"), false)
    await click(row())
    const sheet = find('[role="dialog"][aria-label="Model"]')
    assert.ok(sheet, "tapping the row opens the model picker")
    assert.ok(button("Download Cohere Transcribe 2 Nano"), "Nano is the speech model row")
    assert.ok(button("Download Muesli Cleanup 0.8B"), "Muesli Cleanup 0.8B is the cleanup row")
    assert.equal(button("Search"), undefined)
    assert.ok(button("Choose Normal")?.querySelector('[aria-label="Chosen"]'), "Normal is chosen")
    assert.equal(button("Download Fluid Speech Pro Lite"), undefined)
  })
})

test("a ready model is chosen and Smart runs once its model is ready", async () => {
  const models = fakeBridge(READY)
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws")
    assert.equal(row()?.getAttribute("aria-label"), "Model, Cohere Transcribe 2 Nano. Change model")
    await click(row())
    await until(() => Boolean(button("Choose Muesli Cleanup 0.8B")), "Muesli Cleanup 0.8B row is selectable once ready")
    await click(button("Choose Muesli Cleanup 0.8B"))
    await until(() => models.calls.includes("cleanup:smart"), "choosing Smart asks the phone")
    assert.equal(models.state().cleanup, "smart")
  })
})

test("deleting Smart returns the cleanup mode to Normal", async () => {
  const models = fakeBridge({ ...READY, cleanup: "smart" })
  await mount(<BubbleSettings bridge={fakeBubble()} modelBridge={models.bridge} />, async () => {
    await until(() => Boolean(row()), "the Model row draws")
    await click(row())
    await until(() => Boolean(button("Delete Muesli Cleanup 0.8B")), "Muesli Cleanup 0.8B has its delete control")
    await click(button("Delete Muesli Cleanup 0.8B"))
    await until(() => models.calls.includes("remove:smart"), "deleting asks the phone")
    assert.equal(models.state().cleanup, "normal")
  })
})
