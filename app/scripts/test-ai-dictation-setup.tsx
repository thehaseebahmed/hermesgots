import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"
import { BubbleSettings } from "@/components/bubble-settings"
import { HoldSettingsCard } from "@/components/hold-settings"
import type { BubbleBridge } from "@/lib/bubble-bridge"
import type { BubbleState } from "@/lib/bubble-setup"
import type { HoldBridge, HoldSettings } from "@/lib/desktop-dictation"
import type { LocalModelBridge } from "@/lib/local-model-bridge"
import type { LocalModelsState } from "@/lib/local-model"
import { db } from "@/lib/db"
import { readAIDictationSetup, rememberAIDictationSetup } from "@/lib/ai-dictation-setup"
import { START_FRAMES } from "@/lib/hold-frame"
import { answerBackPress } from "@/lib/native"
import { openOverlayCount } from "@/lib/overlay-back"
import { getSettings, saveSettings } from "@/lib/device-settings"
import { click, find, leave, mount, settle, until } from "./component-kit"

const realFetch = globalThis.fetch
const realAudio = globalThis.AudioContext
const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
const realRecorder = globalThis.MediaRecorder
afterEach(async () => {
  globalThis.fetch = realFetch
  globalThis.AudioContext = realAudio
  globalThis.MediaRecorder = realRecorder
  if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia)
  else delete (navigator as { mediaDevices?: unknown }).mediaDevices
  await db.settings.clear()
  await db.profiles.clear()
})
const button = (text: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text,
  ) ?? null
const toggle = () => find('[role="switch"][data-setup-anchor="ai-dictation-toggle"]')
function nativeModel(ready = false, failFirst = false, failReads = false) {
  let state: LocalModelsState = {
    recommended: "nano",
    selected: ready ? "nano" : null,
    cleanup: "normal",
    models: [
      { id: "nano", phase: ready ? "ready" : "missing" },
      { id: "smart", phase: "missing" },
    ],
  }
  const calls: string[] = []
  const bridge: LocalModelBridge = {
    available: () => true,
    state: async () => {
      if (failReads) throw new Error("Cannot read model inventory")
      return structuredClone(state)
    },
    download: async (id) => {
      calls.push(`download:${id}`)
      if (failFirst) {
        failFirst = false
        state = {
          ...state,
          models: state.models.map((m) => (m.id === id ? { id, phase: "error" } : m)),
        }
        throw new Error("Couldn’t download the model.")
      }
      state = {
        ...state,
        models: state.models.map((m) => (m.id === id ? { id, phase: "ready" } : m)),
      }
    },
    select: async (id) => {
      calls.push(`select:${id}`)
      if (id !== "smart") state = { ...state, selected: id }
    },
    remove: async (id) => {
      calls.push(`remove:${id}`)
    },
    setCleanup: async (cleanup) => {
      calls.push(`cleanup:${cleanup}`)
      state = { ...state, cleanup }
    },
    transcribe: async (wav) => {
      assert.equal(Buffer.from(wav, "base64").subarray(0, 4).toString(), "RIFF")
      calls.push("transcribe")
      return { text: "Device words only." }
    },
    clean: async (text) => ({ text }),
  }
  return {
    bridge,
    calls,
    allowReads: () => {
      failReads = false
    },
  }
}
function nativeBubble(initial: Partial<BubbleState> = {}) {
  const state: BubbleState = {
    enabled: false,
    running: false,
    localTranscription: false,
    microphone: true,
    overlay: true,
    accessibility: true,
    battery: true,
    ...initial,
  }
  const calls: boolean[] = []
  const grants: string[] = []
  let returning: (() => void) | undefined
  const bridge: BubbleBridge = {
    available: () => true,
    state: async () => ({ ...state }),
    setLocalTranscription: async (on) => {
      calls.push(on)
      state.localTranscription = on
    },
    frame: async () => ({ size: 1.15, transparency: 0.3 }),
    setFrame: async () => {
      grants.push("frame")
    },
    requestMicrophone: async () => {
      grants.push("microphone")
      state.microphone = true
      return true
    },
    enable: async () => {
      grants.push("enable")
      state.enabled = true
      state.running = true
      return { started: true }
    },
    disable: async () => {
      grants.push("disable")
      state.enabled = false
      state.running = false
    },
    openOverlay: async () => {
      grants.push("overlay")
      return undefined
    },
    openAccessibility: async () => {
      grants.push("accessibility")
      return undefined
    },
    openBattery: async () => {
      grants.push("battery")
      return undefined
    },
    setBot: async () => {
      grants.push("bot")
    },
    onReturn: (listener) => {
      returning = listener
      return () => {
        returning = undefined
      }
    },
  }
  return { bridge, calls, state, grants, returnFromSettings: () => returning?.() }
}
function nativeHold(initial: Partial<HoldSettings> = {}) {
  let state: HoldSettings = { enabled: false, key: ["AltRight"], look: "dune", ...initial }
  const writes: HoldSettings[] = []
  const actions: string[] = []
  const bridge: HoldBridge = {
    available: () => true,
    availability: async () => ({ available: true }),
    settings: async () => structuredClone(state),
    setSettings: async (next) => {
      state = structuredClone(next)
      writes.push(structuredClone(next))
    },
    permissions: async () => ({ accessibility: true, inputMonitoring: true }),
    request: async (which) => {
      actions.push(which)
    },
    recording: async () => {
      actions.push("recording key")
    },
    frames: async () => structuredClone(START_FRAMES),
    onFrames: async () => () => {},
    setFrame: async () => {
      actions.push("frame")
    },
    restart: async () => {
      actions.push("restart")
    },
  }
  return { bridge, writes, actions }
}

const withoutHost = () => {
  const requests: string[] = []
  globalThis.fetch = (async (input) => {
    requests.push(String(input))
    throw new Error("No host in this test")
  }) as typeof fetch
  return requests
}

function fakeAudio() {
  let processor: { onaudioprocess: ((event: unknown) => void) | null } | undefined
  let tracks = 0
  let opens = 0
  class FakeAudio {
    sampleRate = 16000
    destination = {}
    async resume() {}
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} }
    }
    createScriptProcessor() {
      processor = { onaudioprocess: null }
      return Object.assign(processor, { connect() {}, disconnect() {} })
    }
    async close() {}
  }
  class FakeRecorder {
    static isTypeSupported = () => true
    state = "inactive"
    mimeType = "audio/webm"
    ondataavailable?: (event: { data: Blob }) => void
    onstop?: () => void
    private listeners: { type: string; fn: (e: unknown) => void }[] = []
    start() {
      this.state = "recording"
    }
    stop() {
      this.state = "inactive"
      const e = { data: new Blob(["voice"], { type: "audio/webm" }) }
      this.ondataavailable?.(e)
      this.onstop?.()
      for (const type of ["dataavailable", "stop"])
        for (const l of this.listeners) if (l.type === type) l.fn(e)
    }
    addEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners.push({ type, fn })
    }
  }
  globalThis.AudioContext = FakeAudio as unknown as typeof AudioContext
  globalThis.MediaRecorder = FakeRecorder as unknown as typeof MediaRecorder
  const track = {
    stop() {
      tracks++
    },
    addEventListener() {},
  }
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => {
        opens++
        return { getTracks: () => [track], getAudioTracks: () => [track] }
      },
    },
  })
  return {
    processor: () => processor,
    feed: () =>
      processor?.onaudioprocess?.({
        inputBuffer: { getChannelData: () => new Float32Array(8192).fill(0.1) },
      }),
    stopped: () => tracks,
    opened: () => opens,
  }
}

test("Android AI Dictation coach uses the real Model row and switch, then records two native takes without a host", async () => {
  const models = nativeModel(),
    phone = nativeBubble(),
    audio = fakeAudio()
  const requests: string[] = []
  globalThis.fetch = (async (input) => {
    requests.push(String(input))
    throw new Error("No host in this test")
  }) as typeof fetch
  await mount(<BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} />, async () => {
    await until(() => !!toggle(), "AI Dictation toggle visible")
    await click(toggle())
    await until(() => !!button("Guide me"), "native coach opens")
    assert.equal(phone.calls.length, 0)
    assert.ok(
      find('[role="alertdialog"][aria-label="Set up AI Dictation?"]'),
      "first offer is an accessible dialog",
    )
    await click(button("Guide me"))
    await until(() => !!button("Model, Not selected. Change model"), "real model row")
    assert.equal(toggle()?.getAttribute("aria-checked"), "false")
    await click(button("Model, Not selected. Change model"))
    await until(() => !!button("Download Cohere Transcribe 2 Nano"), "real model picker")
    assert.equal(find('input[type="password"]'), null)
    await click(button("Download Cohere Transcribe 2 Nano"))
    await until(
      () => document.body.textContent?.includes("Turn on AI Dictation") === true,
      "downloaded model selected",
    )
    assert.deepEqual(models.calls.slice(0, 2), ["download:nano", "select:nano"])
    assert.equal(phone.calls.length, 0, "downloading does not enable")
    await click(toggle())
    await until(() => !!button("Try it"), "practice offered, not started")
    assert.equal(button("Record practice take"), null)
    assert.equal(audio.opened(), 0)
    await click(button("Try it"))
    await until(() => !!button("Record practice take"), "practice shown")
    assert.equal(audio.opened(), 0, "practice is private and opt-in")
    assert.deepEqual(phone.calls, [true])
    assert.equal(await readAIDictationSetup(), true)
    for (let i = 0; i < 2; i++) {
      await click(button("Record practice take"))
      await until(
        () => !!button("Stop") && !!audio.processor()?.onaudioprocess,
        "the local PCM recorder is listening",
      )
      assert.ok(find('[data-slot="local-dictation"]'), "the local Dune recorder is used")
      await act(async () => audio.feed())
      await click(button("Stop"))
      await until(
        () => document.body.textContent?.includes("Device words only.") === true,
        "real device mock returned the transcript",
      )
      await click(button(i === 0 ? "Next test" : "Finish"))
    }
    assert.match(document.body.textContent ?? "", /2 of 2 practice takes completed/)
    assert.equal(models.calls.filter((c) => c === "transcribe").length, 2)
    assert.equal(audio.stopped(), 2)
    assert.deepEqual(
      requests,
      [],
      "no host metadata, chat, or history request was made in setup/practice",
    )
    await click(button("Done"))
    await click(toggle())
    await click(toggle())
    assert.deepEqual(phone.calls, [true, false, true], "returning device keeps ordinary switch")
    assert.equal(button("Guide me"), null)
  })
})

test("Mac coach uses the actual model picker and keeps the device off until the real toggle", async () => {
  const models = nativeModel()
  const mac = nativeHold()
  const writes = () => mac.writes.map((next) => next.localTranscription)
  await mount(<HoldSettingsCard bridge={mac.bridge} modelBridge={models.bridge} />, async () => {
    await until(() => !!toggle(), "AI Dictation toggle visible")
    await click(toggle())
    await until(() => !!button("Guide me"), "native coaching offered")
    assert.deepEqual(writes(), [], "merely offering help makes no settings write")
    await click(button("Guide me"))
    await click(button("Model, Not selected. Change model"))
    await until(() => !!button("Download Cohere Transcribe 2 Nano"), "real model picker is visible")
    assert.deepEqual(writes(), [], "opening the model picker is read-only")
    const picker = find('[role="dialog"][aria-label="Model"]')
    assert.ok(picker)
    await act(async () =>
      picker.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    )
    await until(() => !button("Download Cohere Transcribe 2 Nano"), "picker dismissed")
    assert.deepEqual(writes(), [], "dismissing the model picker preserves legacy settings")
    await click(button("Model, Not selected. Change model"))
    await until(() => !!button("Download Cohere Transcribe 2 Nano"), "reopened existing model picker")
    await click(button("Download Cohere Transcribe 2 Nano"))
    await until(
      () => document.body.textContent?.includes("Turn on AI Dictation") === true,
      "ready model",
    )
    assert.deepEqual(writes(), [false], "effective off is pinned only when selecting a model")
    await click(toggle())
    await until(() => !!button("Skip practice"), "native practice offered")
    assert.deepEqual(writes(), [false, true])
    await click(button("Skip practice"))
    assert.equal(toggle()?.getAttribute("aria-checked"), "true")
  })
})

test("Declining native coaching leaves ordinary settings available and never enables a missing model", async () => {
  const models = nativeModel()
  const phone = nativeBubble()
  await mount(<BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} />, async () => {
    await until(() => !!toggle(), "AI switch")
    await click(toggle())
    await until(() => !!button("Not now"), "offer help")
    await click(button("Not now"))
    await until(() => button("Not now") === null, "guide closes")
    assert.equal(await readAIDictationSetup(), true)
    assert.deepEqual(phone.calls, [])
    await click(toggle())
    await until(() => !!button("Download Cohere Transcribe 2 Nano"), "ordinary model picker")
    assert.equal(button("Guide me"), null)
    await click(button("Download Cohere Transcribe 2 Nano"))
    await until(
      () =>
        models.calls.includes("select:nano") && !find('[data-setup-anchor="ai-dictation-model"]'),
      "model selected and manual picker settled",
    )
    assert.equal(
      find('[data-setup-anchor="ai-dictation-model"]'),
      null,
      "manual selection does not keep a coach row",
    )
    assert.deepEqual(phone.calls, [])
    await click(toggle())
    await until(() => toggle()?.getAttribute("aria-checked") === "true", "ordinary enable")
    assert.deepEqual(phone.calls, [true])
    assert.equal(button("Try it"), null)
  })
})

test("A failed download never enables AI Dictation and coaching follows the real retry", async () => {
  const models = nativeModel(false, true)
  const phone = nativeBubble()
  await mount(<BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} />, async () => {
    await until(() => !!toggle(), "AI switch")
    await click(toggle())
    await until(() => !!button("Guide me"), "guide offered")
    await click(button("Guide me"))
    await click(button("Model, Not selected. Change model"))
    await until(() => !!button("Download Cohere Transcribe 2 Nano"), "actual picker")
    await click(button("Download Cohere Transcribe 2 Nano"))
    await until(
      () => document.body.textContent?.includes("Try the download again") === true,
      "failed guide",
    )
    assert.deepEqual(phone.calls, [])
    await click(button("Model, Not selected. Change model"))
    await until(() => !!button("Download Cohere Transcribe 2 Nano"), "retry in actual picker")
    await click(button("Download Cohere Transcribe 2 Nano"))
    await until(
      () => document.body.textContent?.includes("Turn on AI Dictation") === true,
      "retry ready",
    )
    assert.deepEqual(phone.calls, [])
    await click(toggle())
    await until(() => !!button("Try it"), "enable and opt-in practice offer")
    assert.deepEqual(phone.calls, [true])
  })
})

test("Replay on an Android phone with no grants follows the real Bubble permissions and does not request anything itself", async () => {
  const models = nativeModel()
  const phone = nativeBubble({
    microphone: false,
    overlay: false,
    accessibility: false,
    battery: false,
  })
  const requests = withoutHost()
  await mount(
    <BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} replay />,
    async () => {
      await until(() => !!button("Guide me"), "replay starts without first toggling AI Dictation")
      assert.equal(toggle(), null, "the AI switch is still hidden by the actual Bubble card")
      await click(button("Guide me"))
      await until(
        () => document.body.textContent?.includes("Bubble") === true,
        "Bubble is the next real control",
      )
      assert.deepEqual(phone.grants, [])
      assert.deepEqual(phone.calls, [])
      await click(find('[role="switch"][data-setup-anchor="ai-dictation-bubble"]'))
      await until(() => !!button("Allow"), "permission walk starts with microphone")
      await click(button("Not now"))
      assert.deepEqual(phone.grants, [], "the built-in permission walk can be canceled")
      await click(find('[role="switch"][data-setup-anchor="ai-dictation-bubble"]'))
      await click(button("Allow"))
      await until(() => !!button("Open"), "overlay permission")
      await click(button("Open"))
      phone.state.overlay = true
      await act(async () => phone.returnFromSettings())
      await until(
        () =>
          phone.grants.includes("overlay") &&
          document.body.textContent?.includes("Type into other apps") === true,
        "accessibility permission",
      )
      await click(button("Open"))
      phone.state.accessibility = true
      await act(async () => phone.returnFromSettings())
      await until(
        () => document.body.textContent?.includes("Keep the Bubble running") === true,
        "battery permission",
      )
      await click(button("Allow"))
      phone.state.battery = true
      await act(async () => phone.returnFromSettings())
      await until(
        () => !!toggle() && !!button("Model, Not selected. Change model"),
        "real model step after grants",
      )
      assert.deepEqual(phone.grants, [
        "microphone",
        "overlay",
        "accessibility",
        "battery",
        "enable",
      ])
      assert.deepEqual(phone.calls, [], "permissions do not turn AI Dictation on")
      assert.deepEqual(models.calls, [])
      assert.deepEqual(requests, [])
    },
  )
})

for (const platform of ["Android", "Mac"] as const) {
  test(`${platform} a set-up device starts no guide on replay`, async () => {
    const models = nativeModel(true)
    const phone = nativeBubble({ enabled: true, running: true, localTranscription: true })
    const mac = nativeHold({ enabled: true, localTranscription: true, look: "compact" })
    const audio = fakeAudio()
    const requests = withoutHost()
    const page = () =>
      platform === "Android" ? (
        <BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} replay />
      ) : (
        <HoldSettingsCard bridge={mac.bridge} modelBridge={models.bridge} replay />
      )
    // Already configured before this version: the marker may never have existed.
    assert.equal(await readAIDictationSetup(), false)
    await mount(page(), async () => {
      await settle()
      assert.equal(toggle()?.getAttribute("aria-checked"), "true", "the switch reads on")
      assert.equal(button("Guide me"), null, "no setup guide starts")
      assert.equal(button("Use current setup"), null, "no guide dialog starts")
      assert.equal(find('[role="alertdialog"]'), null, "no dialog is drawn")
      assert.equal(find("[data-setup-tip]"), null, "no coach mark is drawn")
      assert.equal(await readAIDictationSetup(), false, "no marker is written")
    })
    assert.equal(audio.opened(), 0)
    assert.deepEqual(phone.calls, [])
    assert.deepEqual(phone.grants, [])
    assert.deepEqual(mac.actions, [])
    assert.deepEqual(mac.writes, [])
    assert.deepEqual(models.calls, [])
    assert.deepEqual(requests, [])
  })
}

test("Replay restores one revoked Bubble grant without turning off an existing local setup", async () => {
  const models = nativeModel(true)
  const phone = nativeBubble({
    enabled: true,
    running: false,
    localTranscription: true,
    overlay: false,
  })
  const requests = withoutHost()
  await rememberAIDictationSetup()
  await mount(
    <BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} replay />,
    async () => {
      await until(
        () => !!button("Guide me") || !!button("Review setup"),
        "guide after permission revocation",
      )
      await click(button("Guide me") ?? button("Review setup"))
      await until(() => !!button("Review permissions"), "requires permission repair")
      assert.equal(
        find('[role="switch"][data-setup-anchor="ai-dictation-bubble"]')?.getAttribute("aria-checked"),
        "true",
      )
      assert.deepEqual(phone.grants, [], "opening the guide never starts native actions")
      await click(button("Review permissions"))
      await until(() => !!button("Open"), "shows the real overlay permission prompt")
      await click(button("Open"))
      phone.state.overlay = true
      await act(async () => phone.returnFromSettings())
      await until(() => !!button("Continue to practice"), "continues existing model after repair")
      assert.equal(toggle()?.getAttribute("aria-checked"), "true")
      assert.deepEqual(
        phone.grants,
        ["overlay", "enable"],
        "does not disable existing service for repair",
      )
      assert.deepEqual(phone.calls, [])
      assert.deepEqual(models.calls, [])
      assert.deepEqual(requests, [])
    },
  )
})

test("Replay reports a failed model inventory read, offers retry, and makes no configuration changes", async () => {
  const models = nativeModel(true, false, true)
  const phone = nativeBubble({ enabled: true, running: true, localTranscription: true })
  const requests = withoutHost()
  await mount(
    <BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} replay />,
    async () => {
      await until(
        () => !!button("Try again"),
        "read failure has a recovery action instead of an incorrect setup",
      )
      assert.match(document.body.textContent ?? "", /Couldn’t read this device’s models/)
      models.allowReads()
      await click(button("Try again"))
      await until(
        () => !!button("Use current setup"),
        "inventory retry restores the configured route",
      )
      await click(button("Use current setup"))
      await until(() => !!button("Record practice take"), "reuses existing enabled model")
      assert.deepEqual(phone.calls, [])
      assert.deepEqual(models.calls, [])
      assert.deepEqual(requests, [])
    },
  )
})

test("Guide practice keeps practice private even with a linked bot available", async () => {
  const models = nativeModel(true)
  const phone = nativeBubble({ enabled: true, running: true, localTranscription: false })
  const audio = fakeAudio()
  const requests = withoutHost()
  await rememberAIDictationSetup()
  const linked = {
    id: "guide-test",
    name: "Guide test bot",
    baseUrl: "https://not-a-real-host.example.invalid/v1",
    apiKey: "test-key-not-a-credential",
    model: "test-model",
    botId: "guide-test",
    createdAt: 1,
    updatedAt: 1,
  }
  await db.profiles.put(linked)
  const saved = await db.settings.toArray()
  await mount(
    <BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} replay />,
    async () => {
      await until(() => !!button("Guide me"), "guide starts for a device without setup")
      await click(button("Guide me"))
      await until(
        () => document.body.textContent?.includes("Turn on AI Dictation") === true,
        "the guide asks for the switch",
      )
      await click(toggle())
      await until(() => !!button("Try it"), "try offered after enabling")
      await click(button("Try it"))
      await until(() => !!button("Record practice take"), "practice visible")
      assert.equal(audio.opened(), 0)
      await click(button("Record practice take"))
      await until(
        () => !!button("Stop") && !!audio.processor()?.onaudioprocess,
        "recording from explicit control",
      )
      await act(async () => audio.feed())
      await click(button("Stop"))
      await until(
        () => document.body.textContent?.includes("Device words only.") === true,
        "local transcript",
      )
      await click(button("Exit setup guide"))
      await until(() => !button("Record practice take"), "practice exits")
      assert.equal(audio.stopped(), 1)
      assert.deepEqual(phone.calls, [true])
      assert.deepEqual(models.calls, ["transcribe"])
      assert.deepEqual(
        requests,
        [],
        "no log, chat, bot, or transcription request leaves the device",
      )
    },
  )
  assert.deepEqual(await db.settings.toArray(), saved)
  assert.deepEqual(await db.profiles.toArray(), [linked])
  assert.equal(await db.conversations.count(), 0, "no thread was created for practice")
})

test("Passively dismissing the first-time setup offer neither turns AI Dictation on nor records a decline", async () => {
  const models = nativeModel()
  const phone = nativeBubble()
  const requests = withoutHost()
  await mount(<BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} />, async () => {
    await until(() => !!toggle(), "AI switch")
    await click(toggle())
    await until(() => !!button("Guide me"), "first offer")
    const intro = find('[role="alertdialog"][aria-label="Set up AI Dictation?"]')
    assert.ok(intro)
    await act(async () =>
      intro.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    )
    await until(() => !button("Guide me"), "passive dismissal")
    assert.equal(await readAIDictationSetup(), false)
    assert.deepEqual(phone.calls, [])
    assert.deepEqual(models.calls, [])
    await click(toggle())
    await until(() => !!button("Guide me"), "first offer remains available")
    await click(button("Not now"))
    await until(() => !button("Guide me"), "intentional dismissal")
    assert.equal(await readAIDictationSetup(), true)
    assert.deepEqual(phone.calls, [])
    assert.deepEqual(requests, [])
  })
})

for (const platform of ["Android", "Mac"] as const) {
  test(`${platform} previously seen AI Dictation restores ordinary settings after the manual model picker closes or its download completes`, async () => {
    const models = nativeModel()
    const phone = nativeBubble({ enabled: true, running: true })
    const mac = nativeHold({ enabled: true, look: "compact" })
    const requests = withoutHost()
    await rememberAIDictationSetup()
    const originalMacSettings = await mac.bridge.settings()
    const page =
      platform === "Android" ? (
        <BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} />
      ) : (
        <HoldSettingsCard bridge={mac.bridge} modelBridge={models.bridge} />
      )
    const ordinary = () => {
      assert.equal(toggle()?.getAttribute("aria-checked"), "false", "mode stays off")
      assert.ok(find('button[aria-label^="Transcription Bot,"]'), "the host Bot row remains")
      assert.ok(
        find(platform === "Android" ? '[aria-label="Bubble size"]' : '[aria-label="Overlay"]'),
        "resize remains part of ordinary settings",
      )
      assert.equal(
        find('[data-setup-anchor="ai-dictation-model"]'),
        null,
        "coach's model row never sticks",
      )
      assert.equal(find("[data-setup-tip]"), null)
      assert.equal(button("Guide me"), null)
      assert.equal(button("Try it"), null)
    }
    const pickRow = () => find('[data-setup-anchor="ai-dictation-model"]')
    const picker = () => find('[role="dialog"][aria-label="Model"]')
    const preparing = () => {
      assert.equal(toggle()?.getAttribute("aria-checked"), "false")
      assert.ok(pickRow(), "show the actual active choice/download")
      assert.equal(find("[data-setup-tip]"), null, "manual path is never a guide")
    }
    const open = async () => {
      await click(toggle())
      await until(() => !!button("Download Cohere Transcribe 2 Nano"), "actual model picker")
      preparing()
    }
    const closeEscape = async () => {
      assert.ok(picker())
      await act(async () =>
        picker()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
      )
      await until(() => !picker() && openOverlayCount() === 0, "picker escaped")
      await until(
        () => !(window.history.state as { gotsOverlay?: string } | null)?.gotsOverlay,
        "overlay history entry removed",
      )
      ordinary()
    }
    const closeBack = async (keepProgress = false) => {
      let result: string | undefined
      await act(async () => {
        if (platform === "Android") result = answerBackPress()
        else window.history.back()
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      if (platform === "Android") assert.equal(result, "popup")
      await until(() => !picker() && openOverlayCount() === 0, "native/browser Back closes picker")
      await until(
        () => !(window.history.state as { gotsOverlay?: string } | null)?.gotsOverlay,
        "overlay history entry removed",
      )
      if (keepProgress) preparing()
      else ordinary()
    }
    window.history.replaceState(null, "")
    await mount(page, async () => {
      await until(() => !!toggle(), "native settings loaded")
      ordinary()
      await open()
      await closeEscape()
      await open()
      await closeBack()
      // Reopen while the old sheet is still in Presence's exit animation. A late
      // close callback from that overlay must not dismiss a new picker.
      await open()
      await act(async () =>
        picker()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
      )
      await click(toggle())
      await until(() => !!picker(), "rapid reopen returns a fresh picker")
      await leave()
      assert.ok(picker(), "completion of the old overlay exit must not close the fresh picker")
      assert.equal(openOverlayCount(), 1)
      await closeBack()
      assert.deepEqual(phone.calls, [], "dismissal does not turn local mode on")
      assert.deepEqual(
        mac.writes,
        [],
        "opening or canceling does not pin legacy implicit preference",
      )
      assert.deepEqual(models.calls, [], "no choice or download was made")
      await open()

      // Pause a real chosen download before the model exists to exercise a late completion
      // after that sheet has been replaced and manually dismissed on the same settings page.
      const nativeDownload = models.bridge.download
      const nativeState = models.bridge.state
      let downloading = false
      let release!: () => void
      const wait = new Promise<void>((resolve) => {
        release = resolve
      })
      models.bridge.download = async (id) => {
        downloading = true
        await wait
        try {
          await nativeDownload(id)
        } finally {
          downloading = false
        }
      }
      models.bridge.state = async () => {
        const state = await nativeState()
        return downloading && state
          ? {
              ...state,
              models: state.models.map((model) =>
                model.id === "nano" ? { id: model.id, phase: "downloading", progress: 10 } : model,
              ),
            }
          : state
      }
      try {
        await click(button("Download Cohere Transcribe 2 Nano"))
        await until(
          () => downloading && !picker(),
          "choosing a model closes its picker while download is pending",
        )
        preparing()
        await click(pickRow())
        await until(() => !!picker(), "manually revisit picker during download")
        await closeBack(true)
      } finally {
        release()
      }
      await until(() => models.calls.includes("select:nano"), "late download picks model once")
      for (let retry = 0; retry < 100 && (await getSettings()).pendingModel; retry++) {
        await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
      }
      assert.equal((await getSettings()).pendingModel, undefined, "pending choice has settled")
      await until(() => !pickRow(), "completed download restores ordinary card")
      ordinary()
      assert.deepEqual(phone.calls, [], "download cannot turn local mode on")
      assert.deepEqual(
        mac.writes,
        platform === "Mac" ? [{ ...originalMacSettings, localTranscription: false }] : [],
        "implicit-off preference is pinned only by explicit selection without changing other fields",
      )
      assert.deepEqual(models.calls, ["download:nano", "select:nano"])
      await click(toggle())
      await until(
        () => toggle()?.getAttribute("aria-checked") === "true",
        "explicit retry activates the downloaded model",
      )
      assert.ok(button("Model, Cohere Transcribe 2 Nano. Change model"))
      assert.equal(button("Try it"), null, "manual path never launches practice")
      assert.deepEqual(phone.calls, platform === "Android" ? [true] : [])
      assert.deepEqual(
        mac.writes,
        platform === "Mac"
          ? [
              { ...originalMacSettings, localTranscription: false },
              { ...originalMacSettings, localTranscription: true },
            ]
          : [],
      )
      assert.deepEqual(requests, [], "manual native setup never queries the host picker")
    })
  })
}

for (const lateOutcome of ["resolve", "reject"] as const) {
  test(`Mac stops an in-flight manual download; a late native ${lateOutcome} cannot restore it`, async () => {
    const models = nativeModel()
    const mac = nativeHold({ enabled: true, look: "compact" })
    const requests = withoutHost()
    await rememberAIDictationSetup()
    const originalSettings = await mac.bridge.settings()
    const originalState = models.bridge.state
    let downloading = false
    let finishDownload: (() => void) | undefined
    let returned = false
    models.bridge.state = async () => {
      const state = await originalState()
      return downloading && state
        ? {
            ...state,
            models: state.models.map((model) =>
              model.id === "nano" ? { id: model.id, phase: "downloading", progress: 10 } : model,
            ),
          }
        : state
    }
    models.bridge.download = async (id) => {
      models.calls.push(`download:${id}`)
      downloading = true
      try {
        await new Promise<void>((resolve, reject) => {
          finishDownload =
            lateOutcome === "resolve" ? resolve : () => reject(new Error("Download stopped"))
        })
      } finally {
        returned = true
      }
    }
    models.bridge.remove = async (id) => {
      models.calls.push(`remove:${id}`)
      downloading = false
    }
    try {
      await mount(
        <HoldSettingsCard bridge={mac.bridge} modelBridge={models.bridge} />,
        async () => {
          await until(() => !!toggle(), "native settings")
          await click(toggle())
          await until(() => !!button("Download Cohere Transcribe 2 Nano"), "manual picker")
          await click(button("Download Cohere Transcribe 2 Nano"))
          const row = () => find('[data-setup-anchor="ai-dictation-model"]')
          await until(
            () => downloading && !!row() && !find('[role="dialog"][aria-label="Model"]'),
            "download persists outside picker",
          )
          await click(row())
          await until(
            () => !!button("Stop downloading Cohere Transcribe 2 Nano"),
            "stop affordance is available during native download",
          )
          await click(button("Stop downloading Cohere Transcribe 2 Nano"))
          await until(
            () => models.calls.includes("remove:nano"),
            "Stop actually reaches native removal while download promise is pending",
          )
          await until(() => !downloading, "download canceled")
          const picker = find('[role="dialog"][aria-label="Model"]')
          if (picker) {
            await act(async () =>
              picker.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
            )
          }
          await until(() => !row(), "cancellation restores full ordinary card")
          assert.equal(returned, false, "native download command may still be returning")
          await act(async () => finishDownload?.())
          await until(() => returned, "native download answered after cancellation")
          await leave()
          assert.equal(row(), null, "late completion cannot restore stale progress")
          assert.equal((await getSettings()).pendingModel, undefined)
          assert.ok(find('button[aria-label^="Transcription Bot,"]'))
          assert.equal(toggle()?.getAttribute("aria-checked"), "false")
          assert.deepEqual(models.calls, ["download:nano", "remove:nano"], "no late native select")
          assert.deepEqual(
            mac.writes,
            [{ ...originalSettings, localTranscription: false }],
            "explicit choice may pin off; no enable or other field edits",
          )
          assert.deepEqual(requests, [])
        },
      )
    } finally {
      finishDownload?.()
    }
  })
}

test("A saved pending model choice cannot accidentally enable the previous ready model", async () => {
  const models = nativeModel(true)
  const phone = nativeBubble({ enabled: true, running: true })
  const requests = withoutHost()
  await rememberAIDictationSetup()
  await saveSettings({ pendingModel: "nano" })
  const originalState = models.bridge.state
  models.bridge.state = async () => {
    const state = await originalState()
    return state
      ? {
          ...state,
          models: state.models.map((model) =>
            model.id === "nano" ? { id: model.id, phase: "downloading", progress: 10 } : model,
          ),
        }
      : state
  }
  await mount(<BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} />, async () => {
    await until(
      () => !!toggle() && !!find('[data-setup-anchor="ai-dictation-model"]'),
      "saved choice still pending",
    )
    await click(toggle())
    await until(
      () => !!find('[role="dialog"][aria-label="Model"]'),
      "switch revisits the ongoing choice instead of activating old model",
    )
    assert.equal(toggle()?.getAttribute("aria-checked"), "false")
    assert.deepEqual(phone.calls, [])
    assert.deepEqual(models.calls, [])
    assert.deepEqual(requests, [])
  })
})

for (const platform of ["Android", "Mac"] as const) {
  test(`${platform} manual download failure restores ordinary settings and can retry from the switch`, async () => {
    const models = nativeModel(false, true)
    const phone = nativeBubble({ enabled: true, running: true })
    const mac = nativeHold({ enabled: true })
    const requests = withoutHost()
    await rememberAIDictationSetup()
    const page =
      platform === "Android" ? (
        <BubbleSettings bridge={phone.bridge} modelBridge={models.bridge} />
      ) : (
        <HoldSettingsCard bridge={mac.bridge} modelBridge={models.bridge} />
      )
    const modelRow = () => find('[data-setup-anchor="ai-dictation-model"]')
    await mount(page, async () => {
      await until(() => !!toggle(), "native settings")
      await click(toggle())
      await until(() => !!button("Download Cohere Transcribe 2 Nano"), "manual picker")
      await click(button("Download Cohere Transcribe 2 Nano"))
      await until(
        () => models.calls.includes("download:nano") && !modelRow(),
        "failure releases the temporary model row",
      )
      assert.ok(find('button[aria-label^="Transcription Bot,"]'))
      assert.equal(toggle()?.getAttribute("aria-checked"), "false")
      assert.deepEqual(phone.calls, [])
      await click(toggle())
      await until(
        () => !!button("Download Cohere Transcribe 2 Nano"),
        "the actual toggle retries the manual picker",
      )
      await click(button("Download Cohere Transcribe 2 Nano"))
      await until(
        () => models.calls.includes("select:nano") && !modelRow(),
        "successful retry restores ordinary settings",
      )
      assert.equal(toggle()?.getAttribute("aria-checked"), "false")
      assert.deepEqual(models.calls, ["download:nano", "download:nano", "select:nano"])
      assert.deepEqual(phone.calls, [])
      assert.deepEqual(
        mac.writes.map((next) => next.localTranscription),
        platform === "Mac" ? [false] : [],
      )
      assert.deepEqual(requests, [])
    })
  })
}
