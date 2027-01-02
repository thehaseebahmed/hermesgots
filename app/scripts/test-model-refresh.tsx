/**
 * The model chooser's refresh button asks the host for its providers again, and draws the list
 * skeleton while it waits instead of leaving the old list standing with no indication.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { forgetModelMenus } from "@/lib/use-model-menu"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, until } from "./component-kit"

const HOST = "https://model-refresh.invalid/v1"

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: HOST,
  apiKey: "own",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const screen = (
  <MemoryRouter initialEntries={["/bot/p1/profile"]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

const modelRow = () =>
  [...document.querySelectorAll("main button")].find((b) => b.textContent?.startsWith("Model")) ??
  null

const modelRowText = () => modelRow()?.textContent ?? ""

const rowNamed = (name: string) =>
  [...document.querySelectorAll('[role="dialog"] button')].find((b) =>
    b.textContent?.includes(name),
  ) ?? null

const skeleton = () => find('[data-skeleton="model-picker"]')

const menuAnswer = (model: string) =>
  json({
    model,
    provider: "acme",
    providers: [{ slug: "acme", name: "Acme", models: [model] }],
  })

const setupFetch = (
  onOptions: (call: number, url: string) => Promise<Response>,
): typeof fetch =>
  (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return json({ features: ["profile_files", "host_model"] })
    if (url.endsWith("/api/plugins/gots/profile-files")) return json({ files: [] })
    if (url.includes("/api/model/options")) {
      optionsCalls += 1
      return onOptions(optionsCalls, url)
    }
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch

let optionsCalls = 0

test.beforeEach(async () => {
  optionsCalls = 0
  forgetModelMenus()
  await db.hostAnswers.clear()
  await db.profiles.bulkPut([profile])
})

test.afterEach(async () => {
  await db.hostAnswers.clear()
  await db.profiles.clear()
})

test("a refreshed model list shows skeleton rows until the host answers", async () => {
  const realFetch = globalThis.fetch
  let answer: (response: Response) => void = () => undefined
  const held = new Promise<Response>((resolve) => {
    answer = resolve
  })
  let refreshUrl = ""
  try {
    globalThis.fetch = setupFetch((call, url) => {
      if (call === 1) return Promise.resolve(menuAnswer("first-model"))
      refreshUrl = url
      return held
    })
    await mount(screen, async () => {
      await until(() => modelRowText().includes("first-model"), "the profile reads the first model")
      await click(modelRow())
      await until(() => Boolean(rowNamed("Acme")), "the model sheet loads the provider list")

      await click(find('[aria-label="Ask Hermes for its models again"]'))
      assert.match(refreshUrl, /[?&]refresh=true/, "refresh asks the host to probe its providers")
      assert.ok(skeleton(), "the chooser shows skeleton rows while the refresh is pending")
      assert.equal(rowNamed("Acme"), null, "the old provider rows leave while the fresh list loads")

      answer(menuAnswer("second-model"))
      await until(
        () => !skeleton() && Boolean(rowNamed("second-model")),
        "the fresh model rows replace the skeleton",
      )
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("a failed model refresh clears the skeleton and keeps the loaded rows", async () => {
  const realFetch = globalThis.fetch
  let fail: (error: Error) => void = () => undefined
  const held = new Promise<Response>((_resolve, reject) => {
    fail = reject
  })
  try {
    globalThis.fetch = setupFetch((call) => {
      if (call === 1) return Promise.resolve(menuAnswer("first-model"))
      return held
    })
    await mount(screen, async () => {
      await until(() => modelRowText().includes("first-model"), "the profile reads the first model")
      await click(modelRow())
      await until(() => Boolean(rowNamed("Acme")), "the model sheet loads the provider list")

      await click(find('[aria-label="Ask Hermes for its models again"]'))
      assert.ok(skeleton(), "the chooser shows skeleton rows while the refresh is pending")

      fail(new Error("offline"))
      await until(
        () => !skeleton() && Boolean(rowNamed("Acme")),
        "the loaded rows return after the failed refresh",
      )
    })
  } finally {
    globalThis.fetch = realFetch
  }
})
