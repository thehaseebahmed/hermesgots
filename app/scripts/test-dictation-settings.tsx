/**
 * Settings › Dictation: the Bubble card's states, the grant walk that skips
 * what is already allowed and starts the service once none is missing, the bot picker grouped by
 * host with each bot's speech line, and the History row.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"

import { BubbleSettings } from "@/components/bubble-settings"
import { DictationHistory } from "@/components/dictation-history"
import type { BubbleBridge } from "@/lib/bubble-bridge"
import type { BubbleState } from "@/lib/bubble-setup"
import { db, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { SettingsList } from "@/screens/settings-place"
import { click, find, leave, mount, settle, until } from "./component-kit"

const realFetch = globalThis.fetch
afterEach(async () => {
  globalThis.fetch = realFetch
  await db.profiles.clear()
  await db.settings.clear()
})

function bot(id: string, name: string, host: string, createdAt: number): Profile {
  return {
    id,
    name,
    baseUrl: `https://${host}/v1`,
    apiKey: "k",
    model: "",
    botId: id,
    createdAt,
    updatedAt: createdAt,
  }
}

function fakeBridge(initial: BubbleState) {
  const state = { ...initial }
  const frame = { size: 1, transparency: 0 }
  const calls: string[] = []
  const returning = new Set<() => void>()
  const bridge: BubbleBridge = {
    available: () => true,
    state: async () => ({ ...state }),
    setLocalTranscription: async (on: boolean) => {
      calls.push(`local:${on}`)
      state.localTranscription = on
    },
    frame: async () => ({ ...frame }),
    setFrame: async (next) => {
      calls.push(`frame:${next.size}:${next.transparency}`)
      Object.assign(frame, next)
    },
    requestMicrophone: async () => {
      calls.push("requestMicrophone")
      return state.microphone
    },
    enable: async () => {
      calls.push("enable")
      state.enabled = true
      return { started: true }
    },
    disable: async () => {
      calls.push("disable")
      state.enabled = false
    },
    openOverlay: async () => {
      calls.push("openOverlay")
      return undefined
    },
    openAccessibility: async () => {
      calls.push("openAccessibility")
      return undefined
    },
    openBattery: async () => {
      calls.push("openBattery")
      return undefined
    },
    setBot: async (id) => {
      calls.push(`setBot:${id}`)
    },
    onReturn: (listener) => {
      returning.add(listener)
      return () => {
        returning.delete(listener)
      }
    },
  }
  return {
    bridge,
    state,
    calls,
    returning: (times = 1) => {
      assert.ok(returning.size > 0, "the return listener is registered while a screen is open")
      for (let round = 0; round < times; round++) {
        for (const listener of [...returning]) listener()
      }
    },
  }
}

const switchOf = () => document.querySelector('[role="switch"][aria-label="Bubble"]')

test("off shows the Bubble card and the four grants, each Allowed or Not yet", async () => {
  const { bridge } = fakeBridge({
    enabled: false,
    running: false,
    localTranscription: false,
    microphone: true,
    overlay: false,
    accessibility: false,
    battery: false,
  })
  await mount(<BubbleSettings bridge={bridge} />, async () => {
    await until(() => Boolean(switchOf()), "the card draws once the phone answers")
    assert.match(
      document.body.textContent ?? "",
      /Talk into any app, from the mark or your keyboard’s mic\./,
    )
    assert.equal(switchOf()?.getAttribute("aria-checked"), "false")
    const words = document.body.textContent ?? ""
    assert.match(words, /Android needs 4 permissions/)
    assert.equal(
      document.querySelector('[role="switch"][aria-label="On this device"]'),
      null,
      "On this device stays hidden until every permission is allowed",
    )
    const rows = [...document.querySelectorAll(".min-h-12")].map((row) => row.textContent?.trim())
    assert.deepEqual(rows, [
      "MicrophoneAllowed",
      "Float over appsNot yet",
      "Type into appsNot yet",
      "Keep runningNot yet",
    ])
  })
})

test("turning on walks the missing grants one at a time, skips allowed ones, and starts", async () => {
  const fake = fakeBridge({
    enabled: false,
    running: false,
    localTranscription: false,
    microphone: true,
    overlay: false,
    accessibility: false,
    battery: false,
  })
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(() => Boolean(switchOf()), "the card is on screen")
    await click(switchOf())
    assert.match(document.body.textContent ?? "", /Step 2 of 4/)
    assert.match(document.body.textContent ?? "", /Float over other apps/)
    assert.deepEqual(fake.calls, [], "opening the first missing grant starts nothing by itself")

    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Open"))
    assert.deepEqual(fake.calls, ["openOverlay"])
    fake.state.overlay = true
    await act(async () => fake.returning())
    await settle()
    assert.match(document.body.textContent ?? "", /Step 3 of 4/)
    assert.match(document.body.textContent ?? "", /Type into other apps/)
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Open"))
    assert.deepEqual(fake.calls, ["openOverlay", "openAccessibility"])
    fake.state.accessibility = true
    await act(async () => fake.returning())
    await until(
      () => document.body.textContent?.includes("Keep the Bubble running") === true,
      "the battery exemption is the last missing grant",
    )
    assert.match(document.body.textContent ?? "", /Step 4 of 4/)
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Allow") ?? null)
    assert.deepEqual(fake.calls, ["openOverlay", "openAccessibility", "openBattery"])
    fake.state.battery = true
    await act(async () => fake.returning())
    await until(
      () => fake.calls.includes("enable"),
      "the service starts once all four are allowed",
    )
    await until(
      () => Boolean(document.body.textContent?.includes("Hears your recordings")),
      "the card draws its on rows",
    )
    assert.match(document.body.textContent ?? "", /Hears your recordings/)
    assert.equal(
      document.body.textContent?.includes("Recordings from Gots and other apps"),
      false,
      "History lives below the card, not in it",
    )
    assert.match(
      document.body.textContent ?? "",
      /Works with Gots closed\. To turn it off, drag it to the bottom or use the notification\./,
    )
  })
})

test("a press on the switch while walking the grants puts the walk away", async () => {
  const fake = fakeBridge({
    enabled: false,
    running: false,
    localTranscription: false,
    microphone: true,
    overlay: false,
    accessibility: false,
    battery: false,
  })
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(() => Boolean(switchOf()), "the card is on screen")
    await click(switchOf())
    assert.match(document.body.textContent ?? "", /Step 2 of 4/)
    await click(switchOf())
    assert.match(document.body.textContent ?? "", /Android needs 4 permissions/)
    assert.deepEqual(fake.calls, [], "cancelling asks nothing of the phone")
  })
})

test("one return seen twice starts the Bubble once", async () => {
  const fake = fakeBridge({
    enabled: false,
    running: false,
    localTranscription: false,
    microphone: true,
    overlay: false,
    accessibility: false,
    battery: false,
  })
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(() => Boolean(switchOf()), "the card is on screen")
    await click(switchOf())
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Open"))
    fake.state.overlay = true
    fake.state.accessibility = true
    fake.state.battery = true
    await act(async () => fake.returning(2))
    await until(() => fake.calls.includes("enable"), "the service starts")
    await settle()
    assert.equal(
      fake.calls.filter((one) => one === "enable").length,
      1,
      "a resume and a tab shown again are one return",
    )
  })
})

test("a grant still missing after coming back stays on its step and starts nothing", async () => {
  const fake = fakeBridge({
    enabled: false,
    running: false,
    localTranscription: false,
    microphone: true,
    overlay: false,
    accessibility: false,
    battery: false,
  })
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(() => Boolean(switchOf()), "the card is on screen")
    await click(switchOf())
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Open"))
    await act(async () => fake.returning())
    await settle()
    assert.match(document.body.textContent ?? "", /Step 2 of 4/)
    assert.equal(fake.calls.includes("enable"), false)
  })
})

test("Not now leaves the Bubble off and the grants list back", async () => {
  const fake = fakeBridge({
    enabled: false,
    running: false,
    localTranscription: false,
    microphone: true,
    overlay: false,
    accessibility: false,
    battery: false,
  })
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(() => Boolean(switchOf()), "the card is on screen")
    await click(switchOf())
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Not now"))
    assert.match(document.body.textContent ?? "", /Android needs 4 permissions/)
    assert.equal(fake.calls.includes("enable"), false)
  })
})

test("turning off keeps each grant Allowed, and the card has no History row", async () => {
  const fake = fakeBridge({
    enabled: true,
    running: true,
    localTranscription: false,
    microphone: true,
    overlay: true,
    accessibility: true,
    battery: true,
  })
  await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(
      () => Boolean(document.body.textContent?.includes("Hears your recordings")),
      "the on card draws",
    )
    assert.equal(
      document.body.textContent?.includes("Recordings from Gots and other apps"),
      false,
      "History lives below the card, not in it",
    )
    await click(switchOf())
    await until(
      () => document.body.textContent?.includes("Android needs 4 permissions") === true,
      "the off card draws",
    )
    assert.deepEqual(fake.calls, ["disable"])
    assert.ok(
      document.querySelector('[role="switch"][aria-label="On this device"]'),
      "On this device shows while every grant stays Allowed",
    )
    const allowed = [...document.querySelectorAll(".min-h-12")].map((row) =>
      row.textContent?.includes("Allowed"),
    )
    assert.deepEqual(allowed, [true, true, true, true], "grants stay Allowed after turning off")
  })
})

test("a missing grant on an enabled Bubble shows the grants instead of the Bot row", async () => {
  const fake = fakeBridge({
    enabled: true,
    running: true,
    localTranscription: false,
    microphone: true,
    overlay: true,
    accessibility: false,
    battery: true,
  })
  await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(() => Boolean(switchOf()), "the card draws")
    const words = document.body.textContent ?? ""
    assert.match(words, /Android needs 4 permissions/)
    const rows = [...document.querySelectorAll(".min-h-12")].map((row) => row.textContent?.trim())
    assert.deepEqual(rows, [
      "MicrophoneAllowed",
      "Float over appsAllowed",
      "Type into appsNot yet",
      "Keep runningAllowed",
    ])
    assert.equal(
      words.includes("Hears your recordings"),
      false,
      "the Transcription Bot row stays hidden while a grant is missing",
    )
  })
})

test("returning to the app re-reads the grants", async () => {
  const fake = fakeBridge({
    enabled: true,
    running: true,
    localTranscription: false,
    microphone: true,
    overlay: true,
    accessibility: true,
    battery: true,
  })
  await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(
      () => Boolean(document.body.textContent?.includes("Hears your recordings")),
      "the on card draws",
    )
    fake.state.accessibility = false
    await act(async () => fake.returning())
    await settle()
    assert.match(document.body.textContent ?? "", /Android needs 4 permissions/)
    assert.equal(document.body.textContent?.includes("Hears your recordings"), false)
  })
})

test("the bot sheet groups by host, shows each bot's speech line, and picks this phone's bot", async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    if (url.endsWith("/info"))
      return json({
        features: ["speech_model"],
        dictation: {
          ready: true,
          model: "whisper-large-v3",
          provider: { name: "local", cloud: false },
        },
      })
    if (url.endsWith("/speech"))
      return url.includes("home.example")
        ? json({ speech: { model: "whisper-large-v3" } })
        : json({ speech: { model: "" } })
    return json({}, 404)
  }) as typeof fetch
  const fake = fakeBridge({ enabled: true, running: true, microphone: true, overlay: true, accessibility: true, battery: true })
  await db.profiles.bulkPut([
    bot("p1", "Hermes", "home.example", 1),
    bot("p2", "Scout", "work.example", 2),
  ])
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(
      () => Boolean(document.body.textContent?.includes("Hears your recordings")),
      "the on card draws",
    )
    await click(document.querySelector('button[aria-label^="Transcription Bot, "]'))
    const sheet = document.querySelector('[role="dialog"][aria-label="Transcription Bot"]')
    assert.ok(sheet, "the bot sheet opens")
    await until(
      () => Boolean(sheet.textContent?.includes("local/whisper-large-v3")),
      "the host speech lines land",
    )
    assert.match(sheet.textContent ?? "", /This phone only\. Switching chats won’t change it\./)
    assert.ok(sheet.textContent?.includes("home.example"), "the host heads its bots")
    assert.ok(sheet.textContent?.includes("work.example"), "and so does the other host")
    assert.ok(sheet.textContent?.includes("local/whisper-large-v3"))
    assert.ok(sheet.textContent?.includes("Dictation off"))
    const scout = [...sheet.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Scout"),
    )
    assert.ok(scout, "Scout is listed")
    await click(scout)
    assert.deepEqual(fake.calls, ["setBot:p2"])
    await leave()
    assert.equal(find('[role="dialog"][aria-label="Transcription Bot"]'), null, "the sheet closes")
  })
})

test("History lists each bot's dictations newest first, or says there are none", async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    if (url.includes("empty.example")) return json({ dictations: [] })
    if (url.includes("home.example"))
      return json({
        dictations: [
          { id: "d1", text: "Older words", words: 2, ms: 10, at: 100, seenAt: 100 },
          { id: "d3", text: "Newest words", words: 2, ms: 10, at: 300, seenAt: 300 },
        ],
      })
    return json({ dictations: [] })
  }) as typeof fetch
  await db.profiles.bulkPut([
    bot("p1", "Hermes", "home.example", 1),
    bot("p2", "Scout", "empty.example", 2),
  ])
  await mount(<DictationHistory />, async () => {
    await until(() => Boolean(document.body.textContent?.includes("Newest words")), "the rows land")
    const rows = [...document.querySelectorAll("[data-dictation] span:first-child")].map(
      (row) => row.textContent,
    )
    assert.deepEqual(rows, ["Newest words", "Older words"])
    assert.match(document.body.textContent ?? "", /Hermes · 2 words/)
  })
  await db.profiles.clear()
  await db.profiles.put(bot("p3", "Solo", "empty.example", 3))
  await mount(<DictationHistory />, async () => {
    await until(
      () => Boolean(document.body.textContent?.includes("No dictations yet.")),
      "an empty log says so",
    )
  })
})

test("History groups rows by day and loads the next 25 when the bottom comes into view", async () => {
  const now = Date.now()
  const all = Array.from({ length: 30 }, (_, i) => ({
    id: `row-${String(i).padStart(2, "0")}`,
    text: `Take ${i + 1}`,
    words: 2,
    ms: 1000,
    at: now - i * 3_600_000,
    seenAt: now - i * 3_600_000,
  }))
  const urls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    urls.push(url.pathname + url.search)
    const limit = Number(url.searchParams.get("limit") ?? 20)
    const before = url.searchParams.get("before")
    const beforeId = url.searchParams.get("before_id")
    let start = 0
    if (before !== null && beforeId !== null) {
      const at = Number(before)
      const index = all.findIndex((row) => row.seenAt === at && row.id === beforeId)
      start = index >= 0 ? index + 1 : 0
    }
    return new Response(JSON.stringify({ dictations: all.slice(start, start + limit) }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  }) as typeof fetch
  const callbacks: ((entries: { isIntersecting: boolean }[]) => void)[] = []
  class FakeObserver {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      callbacks.push(cb)
    }
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  const realObserver = globalThis.IntersectionObserver
  globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver
  try {
    await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
    await mount(<DictationHistory />, async () => {
      await until(
        () => document.querySelectorAll("[data-dictation]").length === 25,
        "the first 25 rows draw",
      )
      assert.match(document.body.textContent ?? "", /Today/)
      assert.match(document.body.textContent ?? "", /Yesterday/)
      assert.equal(
        urls.some((one) => one.includes("limit=25")),
        true,
      )
      assert.equal(
        urls.some((one) => one.includes("before_id=")),
        false,
        "one page is enough for 25",
      )
      await act(async () => callbacks.at(-1)?.([{ isIntersecting: true }]))
      await until(
        () => document.querySelectorAll("[data-dictation]").length === 30,
        "the next page loads on scroll",
      )
      assert.equal(
        urls.some((one) => one.includes("before_id=row-24")),
        true,
      )
      assert.match(document.body.textContent ?? "", /Take 30/)
    })
  } finally {
    globalThis.IntersectionObserver = realObserver
  }
})

test("a history row opens its sheet with its words, Copy and Delete", async () => {
  let deleted = ""
  const clipboard: string[] = []
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (text: string) => {
        clipboard.push(text)
      },
    },
    configurable: true,
  })
  const at = Date.now() - 3_600_000
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    if ((init?.method ?? "GET") === "DELETE") {
      deleted = new URL(String(input)).pathname
      return json({ removed: true })
    }
    return json({
      dictations: [
        {
          id: "d1",
          text: "Hello there.",
          heard: "hello, there",
          level: "medium",
          cleaned: true,
          provider: "groq",
          model: "whisper-large-v3",
          words: 2,
          ms: 4200,
          at,
          seenAt: at,
        },
      ],
    })
  }) as typeof fetch
  await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
  await mount(<DictationHistory />, async () => {
    await until(() => Boolean(document.querySelector("[data-dictation='d1']")), "the row lands")
    await click(document.querySelector("[data-dictation='d1']"))
    const sheet = document.querySelector('[role="dialog"]')
    assert.ok(sheet, "the entry sheet opens")
    const words = sheet.textContent ?? ""
    assert.ok(words.indexOf("Transcribed") >= 0)
    assert.ok(
      words.indexOf("Transcribed") <
        words.indexOf("Hermes · 2 words · 4.2s spoken · groq/whisper-large-v3"),
    )
    assert.ok(
      words.indexOf("Hermes · 2 words · 4.2s spoken · groq/whisper-large-v3") <
        words.indexOf("hello, there"),
      "the bot, words, spoken length and transcriber are the subtext under the Transcribed title",
    )
    assert.ok(
      words.indexOf("hello, there") < words.indexOf("Cleaned up"),
      "Cleaned up follows the transcribed words",
    )
    assert.ok(words.indexOf("Cleaned up") < words.indexOf("Medium"))
    assert.ok(
      words.indexOf("Medium") < words.indexOf("Hello there."),
      "the cleanup level is the subtext under the Cleaned up title, and names no model",
    )
    assert.match(words, /Hello there\./)
    assert.equal(words.includes("changed the words"), false)
    const copy = [...sheet.querySelectorAll("button")].find((one) =>
      one.textContent?.includes("Copy"),
    )
    await click(copy)
    await until(() => Boolean(sheet.textContent?.includes("Copied")), "Copy says Copied")
    assert.deepEqual(clipboard, ["Hello there."])
    const del = [...sheet.querySelectorAll("button")].find(
      (one) => one.textContent?.trim() === "Delete",
    )
    await click(del)
    const ask = document.querySelector('[role="alertdialog"][aria-label="Delete this dictation?"]')
    assert.ok(ask, "Delete asks first")
    assert.match(ask.textContent ?? "", /It goes from this device and from its bot's host\./)
    const yes = [...ask.querySelectorAll("button")].find((one) => one.textContent === "Delete")
    await click(yes)
    await until(() => !document.querySelector("[data-dictation='d1']"), "the row leaves")
    assert.match(deleted, /\/dictations\/d1$/)
  })
})

test("a Local dictation's sheet names Local and the model that heard it", async () => {
  const at = Date.now() - 3_600_000
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        dictations: [
          {
            id: "d-local",
            text: "Add milk to the list.",
            heard: "Add milk to the list.",
            provider: "Local",
            model: "Fluid Speech Pro",
            words: 5,
            ms: 2100,
            at,
            seenAt: at,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch
  await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
  await mount(<DictationHistory />, async () => {
    await until(
      () => Boolean(document.querySelector("[data-dictation='d-local']")),
      "the local row lands",
    )
    await click(document.querySelector("[data-dictation='d-local']"))
    const sheet = document.querySelector('[role="dialog"]')
    assert.ok(sheet, "the entry sheet opens")
    const words = sheet?.textContent ?? ""
    assert.ok(
      words.includes("Hermes · 5 words · 2.1s spoken · Fluid Speech Pro"),
      "the Transcribed subtext names the model that heard the local take",
    )
    assert.equal(words.includes("Cleaned up"), false, "a local take draws no cleanup block")
  })
})

test("a Smart-cleaned dictation still shows its cleanup while Smart Cleanup is off", async () => {
  await saveSettings({ developer: true, smartCleanup: false })
  const at = Date.now() - 3_600_000
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        dictations: [
          {
            id: "d-smart",
            text: "- milk\n- eggs",
            heard: "milk eggs",
            level: "smart",
            cleaned: true,
            provider: "Local",
            model: "Fluid Speech Pro",
            words: 2,
            ms: 3600,
            at,
            seenAt: at,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch
  await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
  await mount(<DictationHistory />, async () => {
    await until(
      () => Boolean(document.querySelector("[data-dictation='d-smart']")),
      "the row lands",
    )
    await click(document.querySelector("[data-dictation='d-smart']"))
    const sheet = document.querySelector('[role="dialog"]')
    assert.ok(sheet, "the entry sheet opens")
    const words = sheet?.textContent ?? ""
    assert.ok(words.includes("Transcribed"), "the Transcribed block still draws")
    assert.ok(words.includes("Hermes · 2 words · 3.6s spoken · Fluid Speech Pro"))
    assert.ok(words.includes("Cleaned up"), "the Cleaned up block still draws")
    assert.ok(words.includes("Smart"), "the Smart level still names itself")
    assert.match(words, /- milk\n- eggs/, "the cleaned words still show")
  })
})

test("a take its cleanup left alone still says which cleanup ran", async () => {
  await saveSettings({ developer: true, smartCleanup: true })
  const at = Date.now() - 2_400_000
  const said = "Remind me to call the dentist on Thursday morning."
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        dictations: [
          {
            id: "d-same",
            text: said,
            heard: said,
            level: "smart",
            cleaned: false,
            provider: "Local",
            model: "Fluid Speech Pro",
            words: 9,
            ms: 4200,
            at,
            seenAt: at,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch
  await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
  await mount(<DictationHistory />, async () => {
    await until(
      () => Boolean(document.querySelector("[data-dictation='d-same']")),
      "the row lands",
    )
    await click(document.querySelector("[data-dictation='d-same']"))
    const sheet = document.querySelector('[role="dialog"]')
    assert.ok(sheet, "the entry sheet opens")
    const words = sheet?.textContent ?? ""
    assert.ok(words.includes("Cleaned up"), "cleanup that ran and changed nothing still says so")
    assert.ok(
      words.includes("Smart · nothing to change"),
      "the line names the cleanup and says the words did not move",
    )
    assert.equal(
      words.split(said).length - 1,
      1,
      "the words are drawn once, not twice for a cleanup that left them alone",
    )
  })
})

test("Settings lists Dictation next to Appearance, where the Bubble exists", async () => {
  const opened: string[] = []
  await mount(<SettingsList bubble onOpen={(id) => opened.push(id)} />, async () => {
    await settle()
    const rows = [...document.querySelectorAll('section[aria-label="Settings"] button')]
    const titles = rows.map((row) =>
      row.querySelector(".min-w-0")?.firstElementChild?.textContent?.trim(),
    )
    assert.deepEqual(titles, ["Hosts", "Appearance", "Dictation"])
    const dictation = rows.find((row) => row.textContent?.includes("Dictation"))
    await click(dictation)
    assert.deepEqual(opened, ["dictation"])
  })
})

test("On this device sits above the Bot row, and the Bot row has no coin", async () => {
  const fake = fakeBridge({
    enabled: true,
    running: true,
    localTranscription: false,
    microphone: true,
    overlay: true,
    accessibility: true,
    battery: true,
  })
  await db.profiles.put(bot("p1", "Hermes", "home.example", 1))
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(
      () => Boolean(document.body.textContent?.includes("Hears your recordings")),
      "the on card draws",
    )
    const words = document.body.textContent ?? ""
    assert.ok(
      words.indexOf("On this device") < words.indexOf("Hears your recordings"),
      "the On this device switch sits above the Bot row",
    )
    assert.match(words, /Transcribe your recordings here\./)
    assert.ok(document.querySelector(".bc"), "the card header wears the bot's coin while local is off")
    assert.equal(document.querySelector("svg.lucide-audio-waveform"), null)
    const botRow = document.querySelector('button[aria-label^="Transcription Bot, "]')
    assert.ok(botRow)
    assert.equal(
      botRow.querySelectorAll("svg").length,
      1,
      "the Bot row carries only its chevron, no coin",
    )
    assert.equal(botRow.querySelector(".bc, .bc-body"), null, "no coin on the Bot row")
    const localSwitch = document.querySelector('[role="switch"][aria-label="On this device"]')
    assert.equal(localSwitch?.getAttribute("aria-checked"), "false")
    await click(localSwitch)
    await until(() => Boolean(fake.calls.includes("local:true")), "the switch writes the phone")
    await until(
      () =>
        Boolean(document.querySelector('button[aria-label="Model, Not selected. Change model"]')),
      "the Model row draws above the footer once local transcription is on",
    )
    assert.equal(
      document.body.textContent?.includes("Hears your recordings"),
      false,
      "the Bot row is removed when local transcription is on",
    )
    assert.equal(
      document.body.textContent?.includes("Cleans up your recording."),
      false,
      "nothing mentions bot cleanup",
    )
    assert.equal(document.querySelector('button[aria-label^="Transcription Bot, "]'), null, "the Bot row is gone")
    assert.equal(
      document
        .querySelector('[role="switch"][aria-label="On this device"]')
        ?.getAttribute("aria-checked"),
      "true",
    )
    const modelRow = document.querySelector(
      'button[aria-label="Model, Not selected. Change model"]',
    )
    assert.ok(modelRow)
    assert.equal(document.querySelector(".bc"), null, "the header's bot coin is gone while local is on")
    assert.ok(
      document.querySelector("svg.lucide-audio-waveform"),
      "the card header wears the neutral waveform while local transcription is on",
    )
    const withRow = document.body.textContent ?? ""
    assert.ok(
      withRow.indexOf("On this device") < withRow.indexOf("Model"),
      "the Model row sits under the On this device row",
    )
    assert.match(withRow, /Local model for transcription/)
    assert.equal(modelRow?.querySelectorAll("svg").length, 1, "the model row carries its chevron")
  })
})

test("changing the bot picks it without a toast", async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    if (url.endsWith("/info"))
      return json({ dictation: { ready: true, model: "whisper-large-v3" } })
    if (url.endsWith("/speech")) return json({ speech: { model: "whisper-large-v3" } })
    return json({}, 404)
  }) as typeof fetch
  const fake = fakeBridge({
    enabled: true,
    running: true,
    localTranscription: false,
    microphone: true,
    overlay: true,
    accessibility: true,
    battery: true,
  })
  await db.profiles.bulkPut([
    bot("p1", "Hermes", "home.example", 1),
    bot("p2", "Scout", "work.example", 2),
  ])
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    await until(
      () => Boolean(document.body.textContent?.includes("Hears your recordings")),
      "the on card draws",
    )
    await click(document.querySelector('button[aria-label^="Transcription Bot, "]'))
    const sheet = document.querySelector('[role="dialog"][aria-label="Transcription Bot"]')
    assert.ok(sheet)
    const scout = [...sheet.querySelectorAll("button")].find((one) =>
      one.textContent?.includes("Scout"),
    )
    assert.ok(scout)
    await click(scout)
    await until(() => fake.calls.includes("setBot:p2"), "the bot is picked")
    assert.equal(
      document.body.textContent?.includes("Bubble uses Scout"),
      false,
      "changing the bot shows no toast",
    )
  })
})

test("Resize sizes the Bubble by a corner and the keyboard, within its bounds, and saves it", async () => {
  const fake = fakeBridge({
    enabled: true,
    running: true,
    localTranscription: false,
    microphone: true,
    overlay: true,
    accessibility: true,
    battery: true,
  })
  await mount(<BubbleSettings bridge={fake.bridge} />, async () => {
    const toggle = () =>
      [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-expanded") !== null)
    await until(() => Boolean(toggle()), "Resize shows once the phone says the Bubble's size")
    assert.equal(toggle()?.textContent, "Resize")
    assert.equal(
      document.querySelector('[data-slot="bubble-resize"]'),
      null,
      "closed until pressed",
    )
    await click(toggle() ?? null)
    assert.equal(toggle()?.textContent, "Done")
    const mark = () => document.querySelector("[data-bubble-size]")
    await until(() => Boolean(mark()), "the preview draws once its chunk loads")
    assert.equal(mark()?.getAttribute("data-bubble-size"), "1")
    assert.equal(document.querySelectorAll("[data-corner]").length, 4)

    const corner = document.querySelector('[aria-label="Resize, 100%"]') as HTMLElement
    await act(async () => {
      corner.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))
    })
    await settle()
    assert.deepEqual(
      fake.calls.filter((call) => call.startsWith("frame:")),
      ["frame:1.05:0"],
    )
    assert.equal(mark()?.getAttribute("data-bubble-size"), "1.05")

    for (let press = 0; press < 12; press++) {
      const held = document.querySelector('[aria-label^="Resize, "]') as HTMLElement
      await act(async () => {
        held.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
      })
    }
    await settle()
    assert.equal(
      mark()?.getAttribute("data-bubble-size"),
      "0.85",
      "never smaller than a 44 px target",
    )

    const disc = () => document.querySelector<HTMLElement>("[data-bubble-disc]")
    const solid = Number(disc()?.style.opacity)
    await act(async () => {
      find('[role="slider"][aria-label="Transparency"]')?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "End", bubbles: true }),
      )
    })
    await settle()
    assert.equal(fake.calls.at(-1), "frame:0.85:0.8", "the size is kept as the disc fades")
    assert.ok(Math.abs(Number(disc()?.style.opacity) - solid * 0.2) < 0.001, "the disc fades")
    for (let part = disc()?.nextElementSibling; part; part = part.firstElementChild)
      assert.equal((part as HTMLElement).style.opacity || "1", "1", "the coin stays solid")

    await click(toggle() ?? null)
    assert.equal(document.querySelector('[data-slot="bubble-resize"]'), null, "Done puts it away")
  })
})


test("the voice input warns until Gots is the phone's choice, then says nothing", async () => {
  const ready: BubbleState = {
    enabled: true,
    running: true,
    localTranscription: false,
    microphone: true,
    overlay: true,
    accessibility: true,
    battery: true,
  }
  const base = fakeBridge(ready)
  const opened: string[] = []
  const withVoice = (line: string): BubbleBridge => ({
    ...base.bridge,
    voiceInput: async () => line,
    openVoiceInput: async () => {
      opened.push("open")
      return undefined
    },
  })
  await mount(<BubbleSettings bridge={withVoice("Not chosen")} />, async () => {
    await until(
      () => Boolean(document.body.textContent?.includes("Set Gots Voice Typing")),
      "the warning draws while the phone is not set to Gots",
    )
    assert.match(
      document.body.textContent ?? "",
      /Set Gots Voice Typing as your keyboard to dictate in any app\./,
    )
    const alert = document.querySelector('[data-slot="alert"]')
    assert.ok(alert?.className.includes("bg-warning/10"), "the warning wears the warning tone")
    assert.equal(
      document.querySelector('[data-setup-anchor="ai-dictation-card"] [data-slot="alert"]'),
      null,
      "an alert stands above the card, never in it",
    )
    await click(find('[aria-label="Set up Gots Voice Typing as your keyboard"]'))
    assert.deepEqual(opened, ["open"], "Set up opens the phone's own list")
  })
  await mount(<BubbleSettings bridge={withVoice("Gots")} />, async () => {
    await until(
      () => Boolean(document.body.textContent?.includes("Hears your recordings")),
      "the card draws",
    )
    assert.equal(
      document.body.textContent?.includes("Set Gots Voice Typing"),
      false,
      "no warning once Gots is the phone's choice",
    )
  })
})
