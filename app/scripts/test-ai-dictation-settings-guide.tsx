import assert from "node:assert/strict"
import test from "node:test"
import { Capacitor } from "@capacitor/core"
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router"
import { SettingsGuides, GuidesCard } from "@/components/settings-guides"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { db, type Profile } from "@/lib/db"
import { liveBubbleBridge } from "@/lib/bubble-bridge"
import { setLayout } from "@/lib/layout-choice"
import { rememberAIDictationSetup } from "@/lib/ai-dictation-setup"
import { liveHoldBridge } from "@/lib/desktop-dictation"
import { liveLocalModelBridge } from "@/lib/local-model-bridge"
import { START_FRAMES } from "@/lib/hold-frame"
import { click, find, mount, settle, until } from "./component-kit"

const row = (title: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(title)) ??
  null
const guide = () => row("AI Dictation")
const dialog = () => find('[role="alertdialog"][aria-label$="AI Dictation?"]')
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null
const toggle = () => find('[role="switch"][data-setup-anchor="ai-dictation-toggle"]')
const history = () => find("[data-dictation-history]")
const shell = globalThis as { __TAURI_INTERNALS__?: unknown }
const profile: Profile = {
  id: "ada",
  name: "Ada",
  baseUrl: "https://ada.invalid/v1",
  apiKey: "",
  model: "",
  botId: "ada",
  createdAt: 1,
  updatedAt: 1,
}

test("AI Dictation is alphabetized and independent of both bot guides", async () => {
  const actions: string[] = []
  await mount(
    <GuidesCard
      onAIDictation={() => actions.push("ai")}
      onTalk={() => actions.push("calls")}
      onHostStt={() => actions.push("stt")}
      disabled
    />,
    async () => {
      const rows = [...document.querySelectorAll("button")]
      assert.equal(rows.length, 3)
      assert.match(rows[0].textContent ?? "", /^AI Dictation/)
      assert.match(rows[1].textContent ?? "", /^Calls/)
      assert.match(rows[2].textContent ?? "", /^Speech-to-text/)
      await click(rows[0])
      assert.deepEqual(actions, ["ai"])
      assert.ok(rows[2].disabled, "the native guide is independent of host availability")
    },
  )
})

test("native guide discovery requires supported local dictation, never bot membership", async () => {
  const saved = shell.__TAURI_INTERNALS__
  const originalNative = Capacitor.isNativePlatform
  const originalAvailable = Capacitor.isPluginAvailable
  const originalHold = liveHoldBridge.availability
  let launches = 0
  const list = () => (
    <SettingsGuides
      profiles={[]}
      onAIDictation={() => launches++}
      onHostStt={() => assert.fail("not a host guide")}
    />
  )
  try {
    delete shell.__TAURI_INTERNALS__
    Capacitor.isNativePlatform = () => false
    await mount(list(), async () => {
      assert.equal(guide(), null, "browser lacks native dictation")
    })
    Capacitor.isNativePlatform = () => true
    Capacitor.isPluginAvailable = (name) => name === "Bubble"
    await mount(list(), async () => {
      assert.equal(guide(), null, "older Android without model plugin")
    })
    Capacitor.isPluginAvailable = (name) => name === "Bubble" || name === "LocalStt"
    await mount(list(), async () => {
      await click(guide())
      assert.equal(launches, 1)
      assert.equal(find('[aria-label="Choose a bot"]'), null)
    })
    shell.__TAURI_INTERNALS__ = { invoke: async () => undefined }
    Capacitor.isNativePlatform = () => false
    liveHoldBridge.availability = async () => ({ available: false, problem: "Unsupported Mac" })
    await mount(list(), async () => {
      await settle()
      assert.equal(guide(), null, "Mac hardware can't run native dictation")
    })
    liveHoldBridge.availability = async () => ({ available: true })
    await mount(list(), async () => {
      await until(() => Boolean(guide()), "supported Mac")
      await click(guide())
      assert.equal(launches, 2)
      assert.equal(find('[aria-label="Choose a bot"]'), null)
    })
  } finally {
    Capacitor.isNativePlatform = originalNative
    Capacitor.isPluginAvailable = originalAvailable
    liveHoldBridge.availability = originalHold
    if (saved) shell.__TAURI_INTERNALS__ = saved
    else delete shell.__TAURI_INTERNALS__
  }
})

function Address() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output data-address={location.pathname} data-replay={location.state?.replayGuide ?? ""} />
      <button data-browser-back onClick={() => navigate(-1)}>
        Browser back
      </button>
    </>
  )
}
const address = () => find("[data-address]")?.getAttribute("data-address")
const app = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Address />
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      <Route path="/all/*" element={<LineupScreen />} />
    </Routes>
  </MemoryRouter>
)

type Platform = "Mac" | "Android"
const platforms: Platform[] = ["Mac", "Android"]

/**
 * The device's stand-in with the given on-device state: the Mac's shell, or Android's Capacitor
 * plugins. Every native mutation is recorded and refused.
 */
function deviceShell(platform: Platform, localTranscription: boolean) {
  const writes: string[] = []
  const blocked = (what: string) => () => {
    writes.push(what)
    throw new Error("No mutation permitted")
  }
  const readyModels = async () => ({
    recommended: "lite" as const,
    selected: "lite" as const,
    cleanup: "normal" as const,
    models: [{ id: "lite" as const, phase: "ready" as const }],
  })
  const saved = {
    shell: shell.__TAURI_INTERNALS__,
    hold: { ...liveHoldBridge },
    bubble: { ...liveBubbleBridge },
    model: { ...liveLocalModelBridge },
    native: Capacitor.isNativePlatform,
    plugin: Capacitor.isPluginAvailable,
  }
  const restore = () => {
    if (saved.shell) shell.__TAURI_INTERNALS__ = saved.shell
    else delete shell.__TAURI_INTERNALS__
    Object.assign(liveHoldBridge, saved.hold)
    Object.assign(liveBubbleBridge, saved.bubble)
    Object.assign(liveLocalModelBridge, saved.model)
    Capacitor.isNativePlatform = saved.native
    Capacitor.isPluginAvailable = saved.plugin
  }
  if (platform === "Mac") {
    shell.__TAURI_INTERNALS__ = { invoke: async () => undefined }
    const held = { enabled: true, key: ["AltRight"], look: "dune" as const, localTranscription }
    Object.assign(liveHoldBridge, {
      available: () => true,
      availability: async () => ({ available: true }),
      settings: async () => ({ ...held }),
      permissions: async () => ({ accessibility: true, inputMonitoring: true }),
      frames: async () => START_FRAMES,
      onFrames: async () => () => undefined,
      setSettings: async (next) => {
        writes.push("setSettings")
        held.localTranscription = next.localTranscription
      },
      request: blocked("request"),
      recording: blocked("recording"),
      setFrame: blocked("setFrame"),
      restart: blocked("restart"),
    })
    Object.assign(liveLocalModelBridge, {
      available: () => true,
      state: readyModels,
      download: blocked("download"),
      select: blocked("select"),
      remove: blocked("remove"),
      setCleanup: blocked("setCleanup"),
      transcribe: blocked("transcribe"),
    })
    return { writes, restore }
  }
  delete shell.__TAURI_INTERNALS__
  Capacitor.isNativePlatform = () => true
  Capacitor.isPluginAvailable = (name) => name === "Bubble" || name === "LocalStt"
  const phone = {
    enabled: true,
    running: true,
    localTranscription,
    microphone: true,
    overlay: true,
    accessibility: true,
    battery: true,
  }
  Object.assign(liveBubbleBridge, {
    available: () => true,
    state: async () => ({ ...phone }),
    setLocalTranscription: async (on: boolean) => {
      writes.push("setLocalTranscription")
      phone.localTranscription = on
    },
    frame: async () => ({ size: 1.15, transparency: 0.3 }),
    setFrame: blocked("setFrame"),
    requestMicrophone: async () => true,
    enable: blocked("enable"),
    disable: blocked("disable"),
    openOverlay: async () => undefined,
    openAccessibility: async () => undefined,
    openBattery: async () => undefined,
    voiceInput: async () => "Gots",
    openVoiceInput: async () => undefined,
    setBot: blocked("setBot"),
    onReturn: () => () => undefined,
  })
  Object.assign(liveLocalModelBridge, {
    available: () => true,
    state: readyModels,
    download: blocked("download"),
    select: blocked("select"),
    remove: blocked("remove"),
    setCleanup: blocked("setCleanup"),
    transcribe: blocked("transcribe"),
    clean: async (text: string) => ({ text }),
  })
  return { writes, restore }
}

const cardOf = (platform: Platform) => {
  const body = document.body.textContent ?? ""
  return platform === "Mac"
    ? body.includes("Hold to dictate")
    : body.includes("AI Dictation") && body.includes("On this device")
}

const answered = () =>
  (async () =>
    new Response(JSON.stringify({ dictations: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch

const layouts = ["spotlight", "lineup"] as const
const baseOf = (layout: (typeof layouts)[number]) =>
  layout === "spotlight" ? "/bot/ada/settings" : "/all/settings"

for (const layout of layouts) {
  for (const platform of platforms) {
    test(`${layout}: a set-up ${platform} opens AI Dictation without the guide`, async () => {
      const savedFetch = globalThis.fetch
      const device = deviceShell(platform, true)
      try {
        globalThis.fetch = answered()
        await db.settings.clear()
        await db.profiles.bulkPut([profile, { ...profile, id: "ben", name: "Ben", botId: "ben" }])
        await rememberAIDictationSetup()
        setLayout(layout)
        const base = baseOf(layout)
        await mount(app(base), async () => {
          await until(() => address() === base && Boolean(guide()), "native guide in Settings")
          await click(guide())
          await until(() => address() === `${base}/dictation`, "AI Dictation opens its page")
          await settle()
          assert.equal(dialog(), null, "a set-up device starts no guide")
          assert.ok(cardOf(platform), "the real card is on screen")
          assert.ok(history(), "History is on the page")
          assert.equal(
            find("[data-address]")?.getAttribute("data-replay"),
            "",
            "the replay intent is consumed",
          )
          assert.deepEqual(device.writes, [], "no native write on launch")
        })
      } finally {
        globalThis.fetch = savedFetch
        device.restore()
        await db.settings.clear()
        await db.profiles.clear()
      }
    })

    test(`${layout}: leaving the ${platform} guide keeps the Dictation page on screen`, async () => {
      const savedFetch = globalThis.fetch
      const device = deviceShell(platform, false)
      const enabling = platform === "Mac" ? "setSettings" : "setLocalTranscription"
      try {
        globalThis.fetch = answered()
        await db.settings.clear()
        await db.profiles.bulkPut([profile, { ...profile, id: "ben", name: "Ben", botId: "ben" }])
        setLayout(layout)
        const base = baseOf(layout)
        await mount(app(base), async () => {
          await until(() => address() === base && Boolean(guide()), "native guide in Settings")
          await click(guide())
          await until(
            () => address() === `${base}/dictation` && Boolean(dialog()),
            "the guide starts on a device without setup",
          )
          assert.ok(find('[role="alertdialog"][aria-label="Set up AI Dictation?"]'))
          await click(button("Not now"))
          await until(() => !dialog(), "skipping closes the guide")
          await settle()
          assert.equal(address(), `${base}/dictation`, "skipping keeps the Dictation page")
          assert.ok(cardOf(platform), "the real card stays on screen")
          assert.ok(history(), "History is on screen")
          // Walk the guide to its end: open it again, turn AI Dictation on, skip practice.
          await click(find("[data-browser-back]"))
          await until(() => address() === base && Boolean(guide()), "back in Settings")
          await click(guide())
          await until(() => Boolean(dialog()), "the guide starts again")
          await click(button("Guide me"))
          await until(
            () => document.body.textContent?.includes("Turn on AI Dictation") === true,
            "the guide asks for the switch",
          )
          await click(toggle())
          await until(() => Boolean(button("Skip practice")), "practice offered")
          await click(button("Skip practice"))
          await until(() => !find("[data-setup-tip]"), "the guide closes")
          await settle()
          assert.equal(address(), `${base}/dictation`, "finishing keeps the Dictation page")
          assert.ok(cardOf(platform), "the real card stays on screen")
          assert.ok(history(), "History is on screen")
          assert.deepEqual(device.writes, [enabling], "only enabling wrote a setting")
        })
      } finally {
        globalThis.fetch = savedFetch
        device.restore()
        await db.settings.clear()
        await db.profiles.clear()
      }
    })
  }
}
