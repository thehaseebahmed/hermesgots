/**
 * The profile's files section says why its files are missing: the host's own refusal words when it
 * refused one, and that the host could not be reached when the read never landed.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { HOST_UNREACHABLE } from "@/lib/words"
import { BotHubScreen } from "@/screens/bot-hub"
import { mount, settle, until } from "./component-kit"

const HOST = "https://profile-files.invalid/v1"
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: HOST,
  apiKey: "k",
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

const sectionText = () => document.querySelector("main")?.textContent ?? ""

test.beforeEach(async () => {
  await db.hostAnswers.clear()
  await db.profiles.bulkPut([profile])
})
test.afterEach(async () => {
  await db.hostAnswers.clear()
  await db.profiles.clear()
})

const fakeHost = (onFiles: () => Promise<Response>): typeof fetch =>
  (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/api/plugins/gots/info"))
      return json({ features: ["profile_files", "host_model"] })
    if (url.endsWith("/api/plugins/gots/profile-files")) return onFiles()
    if (url.includes("/api/model/options")) return json({ model: "m", provider: "acme", providers: [] })
    return new Promise<Response>(() => undefined)
  }) as typeof fetch

test("a refused profile file is drawn in the host's words", async () => {
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = fakeHost(async () =>
      json({ error: { message: "That file leads outside the bot's own folder." } }, 400),
    )
    await mount(screen, async () => {
      await until(
        () => sectionText().includes("leads outside the bot"),
        "the host's refusal words are drawn",
      )
      await settle()
      assert.doesNotMatch(sectionText(), /didn.t send its files/, "not the old unreachable wording")
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("a profile files read that never landed says the host could not be reached", async () => {
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = fakeHost(async () => {
      throw new TypeError("Failed to fetch")
    })
    await mount(screen, async () => {
      await until(
        () => sectionText().includes(HOST_UNREACHABLE),
        "the unreachable sentence is drawn",
      )
      await settle()
      assert.doesNotMatch(sectionText(), /didn.t send its files/, "not the old wording")
    })
  } finally {
    globalThis.fetch = realFetch
  }
})
