/**
 * The profile's Models row opens from what the device kept: a reload draws the model from the kept
 * copy while the host is asked again, and a return inside the window asks nothing at all.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { answerKey } from "@/lib/host-answers"
import { forgetModelMenus } from "@/lib/use-model-menu"
import { BotHubScreen } from "@/screens/bot-hub"
import { mount, settle, until } from "./component-kit"

const HOST = "https://model-cache.invalid/v1"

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

const modelRowText = () =>
  [...document.querySelectorAll("main button")].find((b) => b.textContent?.startsWith("Model"))
    ?.textContent ?? ""

const screen = (
  <MemoryRouter initialEntries={["/bot/p1/profile"]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

test.beforeEach(async () => {
  forgetModelMenus()
  await db.hostAnswers.clear()
  await db.profiles.bulkPut([profile])
})

test.afterEach(async () => {
  await db.hostAnswers.clear()
  await db.profiles.clear()
})

test("a visited profile keeps its model on the device and a reload draws it at once", async () => {
  const realFetch = globalThis.fetch
  let modelCalls = 0
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/plugins/gots/info"))
        return json({ features: ["profile_files", "host_model"] })
      if (url.endsWith("/api/plugins/gots/profile-files")) return json({ files: [] })
      if (url.includes("/api/model/options")) {
        modelCalls += 1
        await new Promise((resolve) => setTimeout(resolve, 150))
        return json({
          model: "main-model",
          provider: "acme",
          providers: [{ slug: "acme", name: "Acme", models: ["main-model"] }],
        })
      }
      return new Promise(() => undefined)
    }) as typeof fetch

    await mount(screen, async () => {
      await settle()
      assert.doesNotMatch(modelRowText(), /main-model/, "the first visit has nothing to show yet")
      await until(() => modelRowText().includes("main-model"), "the host's model lands")
    })

    const kept = await db.hostAnswers.get(answerKey(HOST, "model", "menu"))
    assert.equal(kept?.body?.model, "main-model", "the host's model answer is kept on the device")

    // A reload has no in-memory entry and a host that has not answered yet: the row opens from the
    // copy the device kept rather than staying blank until the host answers.
    forgetModelMenus()
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/plugins/gots/info"))
        return json({ features: ["profile_files", "host_model"] })
      if (url.endsWith("/api/plugins/gots/profile-files")) return json({ files: [] })
      if (url.includes("/api/model/options")) {
        modelCalls += 1
        return new Promise(() => undefined)
      }
      return new Promise(() => undefined)
    }) as typeof fetch
    await mount(screen, async () => {
      await until(
        () => modelRowText().includes("main-model"),
        "the kept model stands while the host is asked again",
      )
      assert.ok(modelCalls >= 1, "the host is asked to confirm the kept answer")
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("returning to the profile inside the window shows the model without asking the host", async () => {
  const realFetch = globalThis.fetch
  let modelCalls = 0
  try {
    const answer: typeof fetch = async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/plugins/gots/info"))
        return json({ features: ["profile_files", "host_model"] })
      if (url.endsWith("/api/plugins/gots/profile-files")) return json({ files: [] })
      if (url.includes("/api/model/options")) {
        modelCalls += 1
        return json({
          model: "return-model",
          provider: "acme",
          providers: [{ slug: "acme", name: "Acme", models: ["return-model"] }],
        })
      }
      return new Promise(() => undefined)
    }
    globalThis.fetch = answer as typeof fetch
    await mount(screen, async () => {
      await until(() => modelRowText().includes("return-model"), "the first visit reads the host")
    })
    const first = modelCalls
    await mount(screen, async () => {
      await settle()
      assert.match(modelRowText(), /return-model/, "the row draws the kept model immediately")
      assert.equal(modelCalls, first, "the host is not asked again inside the window")
    })
  } finally {
    globalThis.fetch = realFetch
  }
})
