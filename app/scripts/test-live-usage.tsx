/**
 * The live side of Usage: a bot's accounts read from its host's `usage` route, and a chat's ring,
 * note and card read from the same route plus its session context. Both leave the screen as it is
 * when the host advertises no usage feature.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { forgetReach, noteDevice } from "@/lib/reach"
import { forgetChatUsage } from "@/lib/use-chat-usage"
import { forgetModelMenus } from "@/lib/use-model-menu"
import { setLayout } from "@/lib/layout-choice"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { click, find, mount, settle, until } from "./component-kit"

const HOST = "https://live-usage.invalid"
const realFetch = globalThis.fetch

afterEach(async () => {
  setLayout("lineup")
  globalThis.fetch = realFetch
  await db.profiles.clear()
  await db.conversations.clear()
  forgetModelMenus()
  forgetPluginInfo()
  forgetReach()
  forgetChatUsage()
})

const profile: Profile = {
  id: "p1",
  name: "Ada",
  baseUrl: `${HOST}/v1`,
  apiKey: "test-key",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const laptop = "https://laptop-usage.invalid"
const ben: Profile = {
  id: "p2",
  name: "Ben",
  baseUrl: `${laptop}/p/p2/v1`,
  apiKey: "laptop-key",
  model: "",
  botId: "p2",
  hermesProfile: "p2",
  createdAt: 2,
  updatedAt: 2,
}

const mainChat: Conversation = {
  id: "c-main",
  profileId: "p1",
  hermesSessionId: "s-main",
  title: "Main",
  main: true,
  createdAt: 1,
  updatedAt: 1,
}

const says = (text: string) => (document.body.textContent ?? "").includes(text)

function host({
  features = ["usage", "context", "fallbacks", "llm_providers"],
  claudeUsed = 90,
  chain = [] as { provider: string; model: string }[],
  empty = false,
} = {}) {
  const state = { claudeUsed, chain, empty, usageReads: 0, held: Promise.resolve() }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info")) return json({ features })
    if (url.endsWith("/v1/capabilities"))
      return json({ features: { run_submission: true, run_events_sse: true } })
    if (url.includes("/api/model/options"))
      return json({
        model: "claude-opus",
        provider: "anthropic",
        providers: [
          { slug: "anthropic", name: "Anthropic", models: ["claude-opus"] },
          { slug: "openrouter", name: "OpenRouter", models: ["openrouter/auto"] },
        ],
      })
    if (url.includes("/api/plugins/gots/usage?")) {
      state.usageReads += 1
      await state.held
      const provider = new URL(url).searchParams.get("provider") ?? ""
      const reset = new Date(Date.now() + 3_600_000).toISOString()
      if (state.empty) return json({ object: "gots.usage", provider, plan: null, windows: [] })
      if (provider === "anthropic")
        return json({
          object: "gots.usage",
          provider,
          plan: "Pro",
          windows: [
            {
              label: "Session",
              used_percent: state.claudeUsed,
              resets_at: reset,
              detail: "Resets in an hour",
              scope: null,
            },
          ],
          deciding: { label: "Session" },
        })
      if (provider === "openrouter")
        return json({
          object: "gots.usage",
          provider,
          plan: null,
          windows: [{ label: "Week", used_percent: 10, resets_at: reset }],
          deciding: { label: "Week" },
        })
      return json({ object: "gots.usage", provider, plan: null, windows: [] })
    }
    if (url.includes("/api/plugins/gots/fallbacks")) return json({ fallbacks: state.chain })
    if (url.includes("/api/plugins/gots/sessions/s-main/context"))
      return json({
        object: "gots.context",
        id: "s-main",
        prompt_tokens: 30000,
        output_tokens: 100,
        context_length: 100000,
        model: "claude-opus",
        provider: "anthropic",
        at: Math.floor(Date.now() / 1000),
      })
    if (url.includes("/messages?")) return json({ data: [] })
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (method === "POST" && url.includes("/api/plugins/gots/")) return json({ ok: true })
    return json({}, 404)
  }) as typeof fetch
  return state
}

function Where() {
  const here = useLocation()
  return <p data-slot="where">{here.pathname}</p>
}

const atRoute = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route
        path="/bot/:botId/*"
        element={
          <>
            <BotHubScreen />
            <Where />
          </>
        }
      />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>
)

const atLineup = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route
        path="/all/*"
        element={
          <>
            <LineupScreen />
            <Where />
          </>
        }
      />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>
)

async function onDesktop(body: () => Promise<void>) {
  const real = Element.prototype.getBoundingClientRect
  const realWidth = window.innerWidth
  window.innerWidth = 1440
  Element.prototype.getBoundingClientRect = function () {
    return { ...real.call(this), width: 1440, height: 900 }
  }
  try {
    await body()
  } finally {
    Element.prototype.getBoundingClientRect = real
    window.innerWidth = realWidth
  }
}

const thePath = () => find('[data-slot="where"]')?.textContent ?? ""
const usageButton = () => find('button[aria-label="Usage"]')

test("the usage screen reads the bot's host accounts, refreshes them and lists a fallback out", async () => {
  await db.profiles.put(profile)
  const fake = host({ claudeUsed: 90, chain: [{ provider: "openrouter", model: "auto" }] })
  await mount(atRoute("/bot/p1/usage"), async () => {
    await settle()
    await until(() => says("Claude") && says("OpenRouter"), "the host's accounts draw")
    assert.ok(says("Usage"), "the page heads Usage")
    assert.ok(says("10%"), "Claude shows what is left")
    assert.ok(says("Pro"), "and the plan it reports")
    assert.ok(says("Session"), "with the provider's window label")
    assert.ok(says("Updated"), "and when the read landed")
    assert.equal(says("switches to its fallback"), false, "no fallback row while Claude can run")

    fake.claudeUsed = 100
    await click(find('button[aria-label="Refresh usage"]'))
    await until(() => says("0%") || says("Out"), "a refresh reads the host again")
    await until(
      () => says("is on its fallback, OpenRouter"),
      "an out block shows the fallback plan",
    )
  })
})

test("a host with no signed-in provider offers the way to add one", async () => {
  await db.profiles.put(profile)
  host({ empty: true })
  await mount(atRoute("/bot/p1/usage"), async () => {
    await settle()
    await until(() => says("Sign in to a provider that reports usage"), "the empty screen draws")
    const add = [...document.querySelectorAll("button")].find(
      (one) => one.textContent?.trim() === "Add a provider",
    )
    await click(add ?? null)
    await settle()
    await until(
      () => (find('[data-slot="where"]')?.textContent ?? "") === "/bot/p1/profile/providers",
      "Add a provider opens the profile's provider page",
    )
  })
})

const reset = () => new Date(Date.now() + 3_600_000).toISOString()
const jsonAnswer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

function twoBotsHost() {
  const asked: string[] = []
  const accounts = {
    live: {
      provider: "anthropic",
      plan: "Pro",
      windows: [{ label: "Session", used_percent: 90, resets_at: reset(), scope: "account" }],
      deciding: { label: "Session" },
      identity: "hash-ada",
    },
    laptop: {
      provider: "openai-codex",
      plan: "Plus",
      windows: [{ label: "Week", used_percent: 50, resets_at: reset(), scope: "account" }],
      deciding: { label: "Week" },
      identity: "hash-ben",
    },
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = init?.method ?? "GET"
    asked.push(`${url.hostname}${url.pathname}${url.search}`)
    if (url.pathname.endsWith("/health")) return jsonAnswer({ status: "ok" })
    if (url.pathname.endsWith("/info"))
      return jsonAnswer({ version: "0.163.0", features: ["usage", "fallbacks", "llm_providers"] })
    if (url.pathname.includes("/usage")) {
      const provider = url.searchParams.get("provider") ?? ""
      const own = url.hostname.startsWith("laptop") ? accounts.laptop : accounts.live
      if (provider !== own.provider)
        return jsonAnswer({
          object: "gots.usage",
          provider,
          plan: null,
          windows: [],
          identity: null,
        })
      return jsonAnswer({ object: "gots.usage", ...own, provider })
    }
    if (url.pathname.endsWith("/fallbacks")) return jsonAnswer({ fallbacks: [] })
    if (url.pathname.endsWith("/runs/live")) return jsonAnswer({ run_ids: {} })
    if (url.pathname.endsWith("/api/jobs")) return jsonAnswer({ jobs: [] })
    if (url.pathname.endsWith("/messages")) return jsonAnswer({ data: [] })
    if (method === "POST") return jsonAnswer({ ok: true })
    return jsonAnswer({ error: { message: "none" } }, 404)
  }) as typeof fetch
  return { asked }
}

test("Lineup's Usage shows every bot's account at once", async () => {
  setLayout("lineup")
  await db.profiles.bulkPut([profile, ben])
  const fake = twoBotsHost()
  await mount(atLineup("/all/usage"), async () => {
    await settle()
    await until(() => says("Claude") && says("Codex"), "both bots' accounts draw")
    assert.ok(says("50%"), "Ben's Codex shows what is left")
    assert.ok(says("Ada") && says("Ben"), "both bots are named on the accounts")
    assert.ok(
      fake.asked.some((url) => url.startsWith("laptop-usage.invalid") && url.includes("/usage")),
      "the second bot's host is read too",
    )
  })
})

test("Spotlight's Usage reads only its bot's accounts", async () => {
  setLayout("spotlight")
  await db.profiles.bulkPut([profile, ben])
  const fake = twoBotsHost()
  await mount(atRoute("/bot/p1/usage"), async () => {
    await settle()
    await until(() => says("Claude") && says("10%"), "the current bot's account draws")
    assert.equal(find('button[aria-label^="Show Codex"]'), null, "another bot's account is absent")
    assert.equal(says("50%"), false, "another bot's numbers are absent")
    assert.equal(says("Ben"), false, "another bot is absent")
    assert.equal(
      fake.asked.filter((url) => url.includes("/usage?provider=")).length,
      4,
      "one host's four providers are read once",
    )
    assert.equal(
      fake.asked.some((url) => url.startsWith("laptop-usage.invalid") && url.includes("/usage")),
      false,
      "the other bot's host is not read",
    )
  })
})

test("two bots on one login share a tank", async () => {
  setLayout("lineup")
  await db.profiles.bulkPut([profile, ben])
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    asked.push(`${url.hostname}${url.pathname}${url.search}`)
    if (url.pathname.endsWith("/health")) return jsonAnswer({ status: "ok" })
    if (url.pathname.endsWith("/info"))
      return jsonAnswer({ version: "0.163.0", features: ["usage", "fallbacks", "llm_providers"] })
    if (url.pathname.includes("/usage")) {
      const provider = url.searchParams.get("provider") ?? ""
      if (provider !== "anthropic")
        return jsonAnswer({
          object: "gots.usage",
          provider,
          plan: null,
          windows: [],
          identity: null,
        })
      return jsonAnswer({
        object: "gots.usage",
        provider,
        plan: "Pro",
        windows: [{ label: "Session", used_percent: 90, resets_at: reset(), scope: "account" }],
        deciding: { label: "Session" },
        identity: "same-login-hash",
      })
    }
    if (url.pathname.endsWith("/fallbacks")) return jsonAnswer({ fallbacks: [] })
    if (url.pathname.endsWith("/runs/live")) return jsonAnswer({ run_ids: {} })
    if (url.pathname.endsWith("/api/jobs")) return jsonAnswer({ jobs: [] })
    if (url.pathname.endsWith("/messages")) return jsonAnswer({ data: [] })
    return jsonAnswer({ error: { message: "none" } }, 404)
  }) as typeof fetch
  await mount(atLineup("/all/usage"), async () => {
    await settle()
    await until(() => says("Claude"), "the shared account draws")
    assert.equal(document.querySelectorAll("[data-account]").length, 1, "one tank for one login")
    assert.ok(says("Ada, Ben"), "both bots sit on the shared login")
    assert.ok(
      asked.some((url) => url.startsWith("laptop-usage.invalid") && url.includes("/usage")),
      "both hosts are read",
    )
  })
})

test("Usage reads a bot whose host needs no key", async () => {
  setLayout("spotlight")
  await db.profiles.put({ ...profile, apiKey: "" })
  host()
  await mount(atRoute("/bot/p1/usage"), async () => {
    await settle()
    await until(
      () => find('button[aria-label="Show Claude’s limits"]') !== null,
      "a keyless host's account draws",
    )
  })
})

test("Usage greys the providers still to set up and opens Providers on a tap", async () => {
  setLayout("spotlight")
  await db.profiles.put(profile)
  host()
  await mount(atRoute("/bot/p1/usage"), async () => {
    await settle()
    await until(() => says("Claude"), "usage draws")
    const tiles = [
      ...document.querySelectorAll<HTMLElement>(
        'button[aria-label^="Show "], button[aria-label^="Set up "]',
      ),
    ].map((one) => one.getAttribute("aria-label"))
    assert.deepEqual(
      tiles.filter((label) => label?.startsWith("Set up ")),
      ["Set up Codex", "Set up OpenCode Go"],
      "only the providers not set up are offered, in provider order",
    )
    assert.ok(tiles[0]?.startsWith("Show "), "accounts come before the providers to set up")
    await click(find('button[aria-label="Set up Codex"]'))
    await until(() => thePath() === "/bot/p1/profile/providers", "Providers opens on the bot")
  })
})

test("the phone menu opens Usage beside Settings", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(mainChat)
  host()
  await mount(atRoute("/bot/p1/chat"), async () => {
    await settle()
    const menu = () => find('button[aria-label^="Menu"]')
    await until(() => menu() !== null, "the phone header draws")
    await click(menu())
    const usage = () =>
      [...document.querySelectorAll('button[aria-label="Usage"]')].find(
        (one) => one.getAttribute("aria-current") !== "page",
      ) ?? null
    await until(() => usage() !== null, "the menu offers Usage")
    assert.ok(
      usage()?.previousElementSibling?.getAttribute("aria-label") === "Settings",
      "Usage stands beside Settings",
    )
    await click(usage())
    await until(
      () => (find('[data-slot="where"]')?.textContent ?? "") === "/bot/p1/usage",
      "Usage opens the usage screen",
    )
    await settle()
    await until(() => says("Usage") && says("Claude"), "the usage screen reads the host")
  })
})

test("Lineup opens Usage from its sidebar and menu", async () => {
  setLayout("lineup")
  await db.profiles.bulkPut([profile, ben])
  await db.conversations.bulkPut([
    mainChat,
    { ...mainChat, id: "c-ben", profileId: "p2", hermesSessionId: "s-ben", title: "Ben main" },
  ])
  twoBotsHost()
  await onDesktop(() =>
    mount(atLineup("/all/chat"), async () => {
      await settle()
      await until(() => says("Ada") && says("Ben"), "Lineup draws both bots")
      assert.ok(usageButton(), "the sidebar offers Usage")
      await click(usageButton())
      await until(() => thePath() === "/all/usage", "Usage opens the Lineup Usage page")
      await until(() => says("Claude") && says("Codex"), "the Lineup Usage page reads every bot")
    }),
  )
  twoBotsHost()
  await mount(atLineup("/all/chat"), async () => {
    await settle()
    await until(() => says("Ada") && says("Ben"), "Lineup phone draws both bots")
    await click(find('button[aria-label^="Open the menu"]'))
    await until(() => usageButton() !== null, "the phone menu offers Usage")
    await click(usageButton())
    await until(() => thePath() === "/all/usage", "the phone menu opens the Lineup Usage page")
    await until(() => says("Claude") && says("Codex"), "the phone Usage page reads every bot")
  })
})

test("usage tanks keep a fixed width that changes at the 1024 breakpoint", async () => {
  await db.profiles.put(profile)
  host()
  await mount(atRoute("/bot/p1/usage"), async () => {
    await settle()
    await until(() => says("Claude"), "usage draws on a phone")
    const grid = find('button[aria-label^="Show "]')?.parentElement
    assert.equal(grid?.style.gridTemplateColumns, "repeat(auto-fill, 65px)")
  })
  host()
  await onDesktop(() =>
    mount(atRoute("/bot/p1/usage"), async () => {
      await settle()
      await until(() => says("Claude"), "usage draws wide")
      const grid = find('button[aria-label^="Show "]')?.parentElement
      assert.equal(grid?.style.gridTemplateColumns, "repeat(auto-fill, 88px)")
    }),
  )
})

test("a chat shows the live ring, note and card for its account", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(mainChat)
  host({ claudeUsed: 90 })
  await mount(atRoute("/bot/p1/chat"), async () => {
    await settle()
    await until(() => find('[aria-label^="Usage: Claude"]') !== null, "the ring draws")
    assert.equal(
      find('[aria-label^="Usage: Claude"]')?.getAttribute("aria-label"),
      "Usage: Claude, 10% left",
    )
    await until(() => says("Claude has 10% left"), "the edge note names what is left")
    await click(find('[aria-label^="Usage: Claude"]'))
    const dialog = () => find('[role="dialog"][aria-label="Usage"]')
    await until(() => dialog() !== null, "the card opens")
    assert.ok(dialog()?.textContent?.includes("This chat’s context"))
    assert.ok(dialog()?.textContent?.includes("claude-opus"), "with the session's model")
    assert.ok(dialog()?.textContent?.includes("70k of 100k tokens left"))
    assert.equal(dialog()?.textContent?.includes("Fallback"), false, "no fallback is set")
  })
})

const composerRing = () => find('form [aria-label^="Usage:"]')
const ringSays = () => composerRing()?.getAttribute("aria-label")

/** The device's network goes and comes back, which has a chat read its account again. */
const reconnect = () =>
  act(async () => {
    noteDevice(false)
    noteDevice(true)
  })

test("a refresh the host could not read leaves the chat's ring standing", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(mainChat)
  const fake = host({ claudeUsed: 60 })
  await mount(atRoute("/bot/p1/chat"), async () => {
    await until(() => ringSays() === "Usage: Claude, 40% left", "the ring draws")
    const reads = fake.usageReads
    fake.empty = true
    await reconnect()
    await until(() => fake.usageReads > reads, "the account is read again")
    await settle()
    assert.equal(ringSays(), "Usage: Claude, 40% left", "the last reading stands")
  })
})

test("the ring stands while its account is read, and keeps the reading for the next visit", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(mainChat)
  const fake = host({ claudeUsed: 60 })
  let answer = () => {}
  fake.held = new Promise<void>((done) => (answer = done))
  await mount(atRoute("/bot/p1/chat"), async () => {
    await until(() => fake.usageReads > 0, "the account is asked for")
    await settle()
    const ring = composerRing()
    assert.equal(ringSays(), "Usage: this chat", "the ring waits for the account")
    answer()
    await until(() => ringSays() === "Usage: Claude, 40% left", "the account fills it")
    assert.equal(composerRing(), ring, "in the same button")
  })
  fake.held = new Promise<void>(() => {})
  await mount(atRoute("/bot/p1/chat"), async () => {
    await until(() => ringSays() === "Usage: Claude, 40% left", "a return draws the last reading")
  })
})

test("a provider that reports no usage gets a blank ring of the chat's context", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(mainChat)
  const fake = host({ empty: true })
  await mount(atRoute("/bot/p1/chat"), async () => {
    await until(
      () => ringSays() === "Usage: this chat’s context, 30% used",
      "the ring draws the context",
    )
    assert.equal(composerRing()?.querySelector("[data-provider-mark]"), null, "with no mark in it")
    await click(composerRing())
    const card = find('[role="dialog"][aria-label="Usage"]')
    assert.ok(card?.textContent?.includes("70k of 100k tokens left"), "its card says what is left")
    assert.equal(card?.querySelector("[data-account]"), null, "and names no account")
  })
  fake.held = new Promise<void>(() => {})
  const reads = fake.usageReads
  await mount(atRoute("/bot/p1/chat"), async () => {
    await until(() => fake.usageReads > reads, "a return asks again")
    assert.equal(ringSays(), "Usage: this chat’s context, 30% used", "with the ring still filled")
  })
})

test("a chat card carries the fallback only where the bot has one set", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(mainChat)
  host({ claudeUsed: 90, chain: [{ provider: "openrouter", model: "auto" }] })
  await mount(atRoute("/bot/p1/chat"), async () => {
    await settle()
    await until(() => find('[aria-label^="Usage: Claude"]') !== null, "the ring draws")
    await click(find('[aria-label^="Usage: Claude"]'))
    const dialog = () => find('[role="dialog"][aria-label="Usage"]')
    await until(() => dialog() !== null, "the card opens")
    await until(() => (dialog()?.textContent ?? "").includes("Fallback"), "the fallback row draws")
    assert.ok(dialog()?.textContent?.includes("OpenRouter"))
  })
})

test("a bare host with no usage feature draws the ring blank, and no note", async () => {
  await db.profiles.put(profile)
  await db.conversations.put(mainChat)
  const fake = host({ features: [] })
  await mount(atRoute("/bot/p1/chat"), async () => {
    await until(() => ringSays() === "Usage: this chat", "the ring draws")
    await click(composerRing())
    assert.ok(find('[role="dialog"][aria-label="Usage"]'), "its card opens")
    assert.equal(fake.usageReads, 0, "a route the host doesn't have is never asked")
    assert.equal(says("Claude has"), false, "nor a note")
  })
})
