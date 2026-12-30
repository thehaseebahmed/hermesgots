/**
 * A link opened straight to a page, where the device already holds its bots: the hub then draws in
 * the router's own first commit, before the router listens for a move. The page has to open all the
 * same, with its root behind it.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { db } from "@/lib/db"
import { useAllProfiles } from "@/lib/shared-records"
import { BotHubScreen } from "@/screens/bot-hub"
import { find, mount, until } from "./component-kit"

globalThis.fetch = (async () => new Response("{}", { status: 404 })) as typeof fetch

function Address() {
  const { hubTrail } = (useLocation().state ?? {}) as { hubTrail?: { depth: number } }
  return <output>{hubTrail?.depth}</output>
}
/** Mounts the whole app beneath it only once the bots are held, so its first draw has them. */
function Held({ children }: { children: React.ReactNode }) {
  return useAllProfiles()?.length ? children : null
}

test("a link opens its page in an app whose first draw has its bots", async () => {
  await db.profiles.put({
    id: "p1",
    name: "Hermes",
    baseUrl: "https://h.invalid/v1",
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  })
  await mount(
    <Held>
      <MemoryRouter initialEntries={["/bot/p1/projects"]}>
        <Address />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>
    </Held>,
    async () => {
      await until(
        () => document.querySelector("main h1")?.textContent === "Projects",
        "the page is drawn",
      )
      assert.equal(find("output")?.textContent, "1", "with its root behind it")
    },
  )
})
