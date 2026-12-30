/**
 * The tab of your Chrome a bot is at work in, live under its work row: drawn from the chat's own tab
 * once a picture lands, kept a beat after the work is over, then folded away; nothing for a chat
 * opened after the work.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { createRoot } from "react-dom/client"

import { BrowseLive, FOLD_MS, LINGER_MS } from "@/components/browse-live"
import { find, settle, until } from "./component-kit"

const HOST = { baseUrl: "https://chrome.invalid/v1", apiKey: "own" }
const TAB = {
  tab: 7,
  url: "https://books.example/orders",
  title: "Your orders",
  lent: false,
  control: "bot",
}

/** Answers `/browse/frame` as the plugin does, with no tab until `open` says so. */
function relay() {
  const asked: string[] = []
  const held: unknown[] = []
  const state = { open: true }
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (url.pathname.endsWith("/browse/control")) {
      held.push(JSON.parse(String(init?.body)))
      return json({})
    }
    if (!url.pathname.endsWith("/browse/frame")) return new Promise(() => undefined)
    asked.push(url.search)
    return state.open
      ? json({ ...TAB, id: "f1", image: "AA==", width: 1280, height: 800 })
      : json({ error: { message: "This chat isn't using a tab.", code: "no_tab" } }, 404)
  }) as typeof fetch
  return { asked, held, state, done: () => void (globalThis.fetch = realFetch) }
}

async function draw(
  live: boolean,
  body: (redraw: (live: boolean) => Promise<void>) => Promise<void>,
) {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const opened: number[] = []
  const render = (on: boolean) =>
    act(async () =>
      root.render(
        <BrowseLive
          name="Hermes"
          host={HOST}
          chat="c1"
          live={on}
          onOpen={(tab) => opened.push(tab)}
        />,
      ),
    )
  try {
    await render(live)
    await settle()
    await body(async (on) => {
      await render(on)
      await settle()
    })
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
  return opened
}

test("the chat's own tab is drawn live, says Done a beat after, then folds away", async () => {
  const host = relay()
  try {
    await draw(true, async (redraw) => {
      await until(
        () => find("[data-browse-live]") !== null,
        "the tab is drawn once its picture lands",
      )
      assert.match(host.asked[0], /chat=c1/)
      assert.equal(find("[data-browse-live]")?.getAttribute("data-browse-live"), "live")
      assert.match(find("[data-browse-live]")?.textContent ?? "", /Live.*books\.example/)
      await redraw(false)
      const asked = host.asked.length
      assert.equal(find("[data-browse-live]")?.getAttribute("data-browse-live"), "done")
      assert.equal(find("[data-browse-live]")?.hasAttribute("data-leaving"), false)
      await act(async () => new Promise((resolve) => setTimeout(resolve, LINGER_MS + 50)))
      assert.ok(find("[data-browse-live][data-leaving]"), "it folds up into the work row")
      assert.equal(host.asked.length, asked, "nothing more is asked for once the work is over")
      await act(async () => new Promise((resolve) => setTimeout(resolve, FOLD_MS + 50)))
      assert.equal(find("[data-browse-live]"), null)
    })
  } finally {
    host.done()
  }
})

test("a chat that has opened no tab yet is watched until its first page lands", async () => {
  const host = relay()
  host.state.open = false
  try {
    await draw(true, async () => {
      await until(() => host.asked.length > 0, "the chat's tab is asked for")
      assert.equal(find("[data-browse-live]"), null)
      host.state.open = true
      for (let i = 0; i < 15 && !find("[data-browse-live]"); i += 1)
        await act(async () => new Promise((resolve) => setTimeout(resolve, 100)))
      assert.ok(find("[data-browse-live]"), "the page is drawn once there is one")
    })
  } finally {
    host.done()
  }
})

test("a tap opens the tab whole, and a chat opened after the work draws and asks nothing", async () => {
  const host = relay()
  try {
    const opened = await draw(true, async () => {
      await until(() => find("[data-browse-live] button") !== null, "the tab is drawn")
      await act(async () => {
        find("[data-browse-live] button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
      })
    })
    assert.deepEqual(opened, [7])
    host.asked.length = 0
    await draw(false, async () => {
      assert.equal(find("[data-browse-live]"), null)
    })
    assert.deepEqual(host.asked, [])
  } finally {
    host.done()
  }
})

test("Take over holds the tab and opens it full screen", async () => {
  const host = relay()
  try {
    const opened = await draw(true, async () => {
      await until(
        () => find("[data-browse-live] footer") !== null,
        "the frame's controls are drawn",
      )
      const take = [...document.querySelectorAll("[data-browse-live] footer button")].find(
        (button) => button.textContent === "Take over",
      )
      await act(async () => {
        take?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
      })
      await until(() => host.held.length > 0, "the hold is sent")
      await settle()
    })
    assert.deepEqual(host.held, [{ tab: 7, control: "human" }])
    assert.deepEqual(opened, [7])
  } finally {
    host.done()
  }
})
