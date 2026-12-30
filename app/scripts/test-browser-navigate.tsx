/**
 * The address bar on the browser screen: the one field that moves the page rather than typing into
 * it, and the words it answers with when what was typed is not an address a browser opens.
 *
 * A page with nothing focused takes no text at all, so the field that sends text into the page could
 * not be the way to anywhere: the address is posted as the `go` the host's route already navigates.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BrowserPage } from "@/routes/browser"

import { botProfile, find, json, mount, seedSettings, type, until } from "./component-kit.tsx"

/** The address field, and the form that sends it. */
const bar = () => find('input[aria-label="Address"]')
const form = () => find("form[data-browser-address]") as HTMLFormElement | null

/** What the host answered: one page, alive, and nothing painted (a frame is a picture, not a state). */
const page = () => ({
  object: "gots.browser",
  alive: true,
  url: "about:blank",
  title: "",
  viewport: { w: 390, h: 844 },
  control: "bot",
  frame_url: "",
})

/** A bot on a host of its own, and a host that answers the browser's routes and records the inputs. */
async function device(bot: Profile) {
  await seedSettings({ activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  const sent: unknown[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["browser"] })
    if (url.pathname.endsWith("/browser/input")) {
      const action = (JSON.parse(String(init?.body ?? "{}")) as { action?: unknown }).action
      sent.push(action)
      return json({ object: "gots.browser.input", type: null, control: "bot" })
    }
    return json(page())
  }) as typeof fetch
  return sent
}

const screen = (bot: Profile) => (
  <MemoryRouter initialEntries={[`/browser?bot=${bot.id}`]}>
    <BrowserPage botId={bot.id} />
  </MemoryRouter>
)

/** Submits the address form the way a thumb presses Go. */
async function go() {
  const element = form()
  assert.ok(element, "the address form is on screen")
  await act(async () => {
    element.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
  })
}

test("an address typed bare is the page the browser is sent", async () => {
  const bot = botProfile("browsed", { id: "bot-browsed", botId: "crumb", createdAt: 3 })
  const sent = await device(bot)

  await mount(screen(bot), async () => {
    await until(
      async () => (bar() as HTMLInputElement | null)?.value === "about:blank",
      "the page's address",
    )
    await type(bar(), "example.com")
    await go()
    await until(async () => sent.length === 1, "the address posted")
    assert.deepEqual(sent[0], { type: "go", url: "https://example.com/" })
    assert.equal(
      (bar() as HTMLInputElement).value,
      "https://example.com/",
      "the field wears the address it sent",
    )
  })
})

test("text that is no address is refused in words and posts nothing", async () => {
  const bot = botProfile("browsed", { id: "bot-browsed", botId: "crumb", createdAt: 4 })
  const sent = await device(bot)

  await mount(screen(bot), async () => {
    await until(
      async () => (bar() as HTMLInputElement | null)?.value === "about:blank",
      "the page's address",
    )
    await type(bar(), "javascript:alert(1)")
    await go()
    await until(async () => !!find("[data-browser-error]"), "the refusal")
    assert.match(
      find("[data-browser-error]")?.textContent ?? "",
      /isn't an address a browser opens/,
    )
    assert.equal(sent.length, 0, "a field the host would refuse sends nothing")
  })
})
