/**
 * The bot's phone, live under the work row that uses it: drawn once a picture lands, kept a beat after
 * the work is over, then folded away; nothing for a chat opened after the work or a phone not paired.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { createRoot } from "react-dom/client"

import { FOLD_MS, LINGER_MS } from "@/components/browse-live"
import { PhoneLive } from "@/components/phone-live"
import { find, settle, until } from "./component-kit"

const HOST = { baseUrl: "https://phone.invalid/v1", apiKey: "own" }

/** Answers `/phone/frame` and `/phone/control` as the plugin does. */
function relay() {
  const asked: string[] = []
  const held: unknown[] = []
  const state = { paired: true }
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (url.pathname.endsWith("/phone/control")) {
      held.push(JSON.parse(String(init?.body)))
      return json({})
    }
    if (!url.pathname.endsWith("/phone/frame")) return new Promise(() => undefined)
    asked.push(url.search)
    return state.paired
      ? json({
          control: "bot",
          id: "f1",
          image: "AA==",
          width: 360,
          height: 780,
          screen_width: 1080,
          screen_height: 2340,
          focus: { x: 0.5, y: 0.9, at: 1 },
        })
      : json({ error: { message: "No phone is paired.", code: "not_paired" } }, 409)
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
  let opened = 0
  const render = (on: boolean) =>
    act(async () =>
      root.render(<PhoneLive name="Hermes" host={HOST} live={on} onOpen={() => (opened += 1)} />),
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

test("the phone is drawn live, says Done a beat after, then folds away", async () => {
  const host = relay()
  try {
    await draw(true, async (redraw) => {
      await until(
        () => find("[data-browse-live]") !== null,
        "the phone is drawn once its picture lands",
      )
      assert.match(find("[data-browse-live]")?.textContent ?? "", /Live.*Phone/)
      const figure = find("[data-browse-live] figure")
      assert.match(figure?.getAttribute("aria-label") ?? "", / on its phone$/)
      assert.ok(figure?.querySelector('button[aria-label="Open the phone full screen"]'))
      const touch = find<HTMLElement>("[data-phone-touch]")
      assert.equal(touch?.style.top, "90%", "the bot's last touch is marked where it was")
      await redraw(false)
      assert.equal(find("[data-browse-live]")?.getAttribute("data-browse-live"), "done")
      await act(async () => new Promise((resolve) => setTimeout(resolve, LINGER_MS + 50)))
      assert.ok(find("[data-browse-live][data-leaving]"), "it folds up into the work row")
      await act(async () => new Promise((resolve) => setTimeout(resolve, FOLD_MS + 50)))
      assert.equal(find("[data-browse-live]"), null)
    })
  } finally {
    host.done()
  }
})

test("a phone that isn't paired draws nothing, and nor does a chat opened after the work", async () => {
  const host = relay()
  host.state.paired = false
  try {
    await draw(true, async () => {
      await until(() => host.asked.length > 0, "the phone is asked for")
      await settle()
      assert.equal(find("[data-browse-live]"), null)
    })
    host.asked.length = 0
    host.state.paired = true
    await draw(false, async () => {
      assert.equal(find("[data-browse-live]"), null)
    })
    assert.deepEqual(host.asked, [])
  } finally {
    host.done()
  }
})

test("Take over holds the phone and opens it full screen", async () => {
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
    assert.deepEqual(host.held, [{ control: "human" }])
    assert.equal(opened, 1)
  } finally {
    host.done()
  }
})
