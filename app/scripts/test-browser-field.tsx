/**
 * Typing into the page from a phone (ADR 0228): a tap on a field opens a dialog, because a phone
 * drawing a page's picture has no keyboard to give it, and what the reader types goes to the field
 * the page itself focused.
 *
 * A tap that lands in nothing to type into opens nothing: the dialog is the answer to a field, and
 * a dialog after every tap would stand between the reader and the page. The `…` menu keeps a way in
 * for a page whose text sits somewhere this screen cannot see.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BrowserPage } from "@/routes/browser"

import {
  botProfile,
  click,
  find,
  findAll,
  json,
  missing,
  mount,
  seedSettings,
  settle,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

/**
 * What the host answers: a live page, 16:9 as the pump pins it, with a frame to tap — and the
 * reader holding it, since the page takes no input from a reader while the bot drives (ADR 0228);
 * that gate is `test-browser-bar.tsx`'s.
 */
const page = () => ({
  object: "gots.browser",
  alive: true,
  url: "https://example.com/",
  title: "Example",
  viewport: { w: 1280, h: 720 },
  control: "human",
  frame_url: "http://browser.test/api/plugins/gots/browser/frame?token=t",
})

/**
 * A bot on a host of its own, recording every input sent. Its page is a form in its lower half: a
 * tap there answers a field, a tap in its upper half answers none — the one thing the mock page has
 * to be told, since a still of a page cannot say what it focused.
 */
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
      const action = (JSON.parse(String(init?.body ?? "{}")) as { action?: Record<string, unknown> })
        .action
      sent.push(action)
      const tap = action?.type === "click" && Number(action.y) > 0.5
      return json({
        object: "gots.browser.input",
        type: action?.type ?? null,
        control: "human",
        focus: tap ? { label: "Email", multiline: false } : null,
      })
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

const picture = () => find("[data-browser-frame] img") as HTMLImageElement | null
const dialog = () => find("[data-browser-typing]")
const dialogTitle = () =>
  find('[data-slot="sheet-title"]')?.textContent ?? find("[role=dialog] h2")?.textContent ?? ""

/** Answers the picture the size it is drawn at, which a DOM without layout never measures. */
async function tap(x: number, y: number) {
  const image = picture()
  assert.ok(image, "the page's picture is on screen")
  Object.defineProperty(image, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 }),
  })
  for (const type of ["pointerdown", "pointerup"]) {
    await act(async () => {
      image.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }),
      )
    })
  }
  await settle()
}

test("a tap on a field opens the dialog, and the words go to the page", async () => {
  const bot = botProfile("browsed", { id: "bot-typed", botId: "crumb", createdAt: 11 })
  const sent = await device(bot)

  await mount(screen(bot), async () => {
    await until(async () => Boolean(picture()), "the page's picture")
    await tap(640, 560)
    await until(async () => Boolean(dialog()), "the typing dialog")
    assert.deepEqual(sent[0], { type: "click", x: 0.5, y: 0.778 })
    assert.match(dialogTitle(), /Type into Email/, "the dialog names the field the tap landed in")

    await type(find("#browser-text"), "me@example.com")
    await click(find('[data-browser-typing] button[type="submit"]'))
    await until(async () => sent.length === 2, "the words posted")
    assert.deepEqual(sent[1], { type: "text", text: "me@example.com" })
    await until(async () => !dialog(), "the dialog to close")
  })
})

test("Enter sends the words and then the Return a form waits for", async () => {
  const bot = botProfile("browsed", { id: "bot-typed", botId: "crumb", createdAt: 12 })
  const sent = await device(bot)

  await mount(screen(bot), async () => {
    await until(async () => Boolean(picture()), "the page's picture")
    await tap(640, 560)
    await until(async () => Boolean(dialog()), "the typing dialog")
    await type(find("#browser-text"), "hello")
    await click(find('button[aria-label="Send the text and press Enter"]'))
    await until(async () => sent.length === 3, "the words and the key posted")
    assert.deepEqual(sent.slice(1), [
      { type: "text", text: "hello" },
      { type: "key", key: "Enter" },
    ])
    await until(async () => !dialog(), "the dialog to close")
  })
})

test("a tap that lands in nothing to type into opens no dialog", async () => {
  const bot = botProfile("browsed", { id: "bot-typed", botId: "crumb", createdAt: 13 })
  const sent = await device(bot)

  await mount(screen(bot), async () => {
    await until(async () => Boolean(picture()), "the page's picture")
    await tap(320, 180)
    await until(async () => sent.length === 1, "the tap posted")
    assert.deepEqual(sent[0], { type: "click", x: 0.25, y: 0.25 })
    assert.ok(missing("[data-browser-typing]"), "a link or a button is nothing to type into")
  })
})

test("the menu's Type into the page opens the dialog for the page at large", async () => {
  const bot = botProfile("browsed", { id: "bot-typed", botId: "crumb", createdAt: 14 })
  const sent = await device(bot)

  await mount(screen(bot), async () => {
    await until(async () => Boolean(picture()), "the page's picture")
    await click(find('button[aria-label="Browser options"]'))
    await until(async () => findAll('[role="menuitem"]').length > 0, "the menu to open")
    const row = findAll('[role="menuitem"]').find((one) => wordsOf(one).includes("Type into"))
    assert.ok(row, "the menu offers a way to type")
    await click(row)
    await until(async () => Boolean(dialog()), "the typing dialog")
    assert.match(dialogTitle(), /Type into the page/)
    assert.equal(sent.length, 0, "opening the dialog sends the page nothing")
  })
})
