/**
 * A key typed in Chat draws the box and nothing above it. The bot's hub draws every place, so the
 * composer's words held in the hub's state re-ran all of them on every key (32 ms of work a key on a
 * phone-speed CPU). This holds the hub to drawing only when something it shows changes.
 */
import { countRenders } from "./component-renders.mjs"

import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { ContinuousTalkProvider, useTalkContext } from "@/components/continuous-talk-provider"
import { TalkController } from "@/lib/continuous-talk-controller"
import { BOTS } from "@/components/bots"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { finishTalkOnboarding, TALK_ONBOARDING_KEY } from "@/lib/talk-onboarding-state"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"

// Hosts that never answer, so a test doesn't wait on the network.
globalThis.fetch = () => new Promise(() => undefined)

const bot: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://p1.invalid/v1",
  apiKey: "",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

async function type(words: string) {
  const box = find('textarea[aria-label="Message Hermes"]') as HTMLTextAreaElement
  assert.ok(box, "Hermes's composer is on screen")
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  for (let at = 1; at <= words.length; at += 1)
    await act(async () => {
      set?.call(box, words.slice(0, at))
      box.dispatchEvent(new Event("input", { bubbles: true }))
    })
  await settle()
}

test("typing in Chat draws the composer, not the hub", async () => {
  await db.profiles.bulkPut([bot])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const hub = countRenders("BotHubFor")
      const box = countRenders("PromptForm")

      await type("plan")
      assert.equal(
        (find('textarea[aria-label="Message Hermes"]') as HTMLTextAreaElement).value,
        "plan",
        "the box holds what was typed",
      )
      assert.ok(box() >= 4, `the composer drew for each key (${box()} times)`)
      assert.equal(hub(), 0, `the hub drew ${hub()} times for 4 keys`)

      // The count moves when the hub has to draw: a new message box after "/" opens the pick menu,
      // which the hub draws. Without this, a counter that never counts would pass the check above.
      await type("plan /")
      assert.ok(hub() > 0, "the hub draws when what it shows changes")
    },
  )
  await db.profiles.clear()
})

function LaunchTalkForTest() {
  const talk = useTalkContext()
  return (
    <button
      aria-label="launch test call"
      onClick={() =>
        talk?.launch(
          { ...BOTS[0], id: bot.id },
          { baseUrl: bot.baseUrl, apiKey: bot.apiKey },
          { ready: true, mode: "chained" },
        )
      }
    >
      Launch
    </button>
  )
}

test("live audio ticks draw the waveform, never the real hub or composer", async () => {
  await db.profiles.bulkPut([bot])
  await finishTalkOnboarding()
  const original = TalkController.prototype.start
  let controller: TalkController | undefined
  TalkController.prototype.start = async function () {
    // oxlint-disable-next-line typescript/no-this-alias
    controller = this
    // Simulate connected transport without microphone or network.
    ;(this as unknown as { state(s: string): void }).state("listening")
  }
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <ContinuousTalkProvider>
          <LaunchTalkForTest />
          <Routes>
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </ContinuousTalkProvider>
      </MemoryRouter>,
      async () => {
        await settle()
        await click(find('[aria-label="launch test call"]'))
        await until(
          () => Boolean(controller && document.querySelector("[data-talk-panel]")),
          "call overlay appeared",
        )
        await settle()
        const hub = countRenders("BotHubFor"),
          box = countRenders("PromptForm"),
          waveform = countRenders("VoiceSignal"),
          surface = countRenders("ContinuousTalkSurface")
        for (let i = 0; i < 12; i++) await act(async () => controller!.pushLevel((i + 1) / 12))
        assert.ok(waveform() >= 12, `waveform drew ${waveform()} times`)
        assert.equal(hub(), 0)
        assert.equal(box(), 0)
        assert.equal(surface(), 0)
        await click(find('[aria-label="Minimize call"]'))
        const compactHub = countRenders("BotHubFor"),
          compactSurface = countRenders("ContinuousTalkSurface")
        for (let i = 0; i < 12; i++) await act(async () => controller!.pushLevel((i + 1) / 12))
        assert.equal(compactHub(), 0)
        assert.equal(compactSurface(), 0)
      },
    )
  } finally {
    TalkController.prototype.start = original
    await db.settings.delete(TALK_ONBOARDING_KEY)
    await db.profiles.clear()
  }
})
