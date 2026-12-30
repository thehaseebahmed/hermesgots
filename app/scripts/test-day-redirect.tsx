/**
 * `/day` is the Charm's old address, and it still opens the Charm.
 *
 * The screen and its row took their true names — Charm, at `/charm` — but a bookmark, a notification
 * tapped late or a link a reader kept can still say `day`, so the address stands as a doorway rather
 * than a 404 or the chat splat. The route table is the app's own (`AppRoutes`), so what this holds is
 * the address a reader really types landing on the screen the row draws.
 */
// The phone the charm's row needs first, since Developer Settings' Charm switch — which the screen
// this address lands on stands behind — is only ever on where there is a radio to reach one.
import "./android-bridge.ts"

import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { AppRoutes } from "@/App"
import { db } from "@/lib/db"

import {
  Nav,
  Path,
  botProfile,
  find,
  json,
  mount,
  nav,
  path,
  seedSettings,
  text,
  until,
} from "./component-kit.tsx"

/** The bot's host: the plugin names `takes`, and a day it is asked for holds nothing. */
function serve() {
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/api/plugins/gots/info")) {
      return json({ version: "0.114.0", features: ["takes"] })
    }
    if (url.pathname === "/api/plugins/gots/takes") {
      const day = url.searchParams.get("day") ?? ""
      asked.push(day)
      return json({ object: "gots.takes.day", day, entries: [] })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
  return { asked }
}

/** The app's own screens at an address: the route table and the shell this step changes. */
const app = (at: string) => (
  <MemoryRouter initialEntries={[at]}>
    <Path />
    <Nav />
    <AppRoutes />
  </MemoryRouter>
)

test.beforeEach(async () => {
  await db.delete()
  await db.open()
})

test("the Charm's old address still opens the Charm", async () => {
  serve()
  await seedSettings({ activeProfileId: "bot-1", charm: true })
  await db.profiles.put(botProfile("day-redirect"))
  await mount(app("/day"), async () => {
    await until(async () => path() === "/charm", "the screen's own address")
    assert.equal(
      nav(),
      "REPLACE:/charm",
      "the old address is taken in its place rather than left behind a back press",
    )
    await until(async () => text().includes("Nothing was said this day."), "the day's note")
    assert.equal(
      find('[data-slot="header-title"]')?.textContent,
      "Charm",
      "and the screen drawn is the Charm, not a chat",
    )
  })
})
