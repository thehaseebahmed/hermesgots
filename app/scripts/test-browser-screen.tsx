/**
 * The app's half of the browser contract: the four calls the screen makes and what it takes back.
 *
 * The screen itself is thin — a picture, a tap and a field — so what is held here is the boundary
 * the plugin answers: the route each call takes, the body it sends, and the state parsed from what
 * comes back (an answer missing a field reads as a stopped browser rather than as a broken screen).
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  holdBrowser,
  openBrowser,
  readBrowser,
  readChrome,
  sendBrowserInput,
  sendChromeInput,
} from "@/lib/hermes"
import { json } from "./component-kit.tsx"

const config = { baseUrl: "http://browser.test/v1", apiKey: "key" }

/** A host that answers the four routes, recording each request. */
function host(answer: Record<string, unknown> = {}) {
  const sent: { path: string; method: string; body: unknown }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    sent.push({
      path: url.pathname,
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    return json({
      object: "gots.browser",
      alive: true,
      url: "https://example.com/",
      title: "Example",
      viewport: { w: 390, h: 844 },
      control: "bot",
      frame_url: "http://browser.test/api/plugins/gots/browser/frame?token=t",
      ...answer,
    })
  }) as typeof fetch
  return sent
}

test("opening the browser posts to its open route and reads the page back", async () => {
  const sent = host()
  const page = await openBrowser(config)
  assert.equal(sent[0].path, "/api/plugins/gots/browser/open")
  assert.equal(sent[0].method, "POST")
  assert.equal(page.alive, true)
  assert.equal(page.title, "Example")
  assert.match(page.frame_url, /frame\?token=t$/)
  assert.deepEqual(page.viewport, { w: 390, h: 844 })
  assert.equal(page.control, "bot")
})

test("a read is a read: getting the state starts nothing", async () => {
  const sent = host()
  await readBrowser(config)
  assert.equal(sent[0].path, "/api/plugins/gots/browser")
  assert.equal(sent[0].method, "GET")
})

test("an input is posted as the action the reader made", async () => {
  const sent = host()
  await sendBrowserInput(config, { type: "click", x: 0.25, y: 0.75 })
  assert.equal(sent[0].path, "/api/plugins/gots/browser/input")
  assert.equal(sent[0].method, "POST")
  assert.deepEqual(sent[0].body, { action: { type: "click", x: 0.25, y: 0.75 } })
})

test("a tap answers the field it landed in, and an answer naming none is nothing to type into", async () => {
  host({ control: "bot", focus: { label: "Email", multiline: false } })
  const found = await sendBrowserInput(config, { type: "click", x: 0.5, y: 0.9 })
  assert.deepEqual(found, { control: "bot", focus: { label: "Email", multiline: false } })

  host({ control: "human", focus: null })
  assert.deepEqual(await sendBrowserInput(config, { type: "click", x: 0.5, y: 0.1 }), {
    control: "human",
    focus: null,
  })

  // A host from before the dialog answers no `focus` key at all: the screen asks nothing of it.
  host({})
  assert.equal((await sendBrowserInput(config, { type: "click", x: 0.5, y: 0.1 })).focus, null)
})

test("taking over answers who holds the browser", async () => {
  let sent = host({ control: "human" })
  assert.equal(await holdBrowser(config, "human"), "human")
  assert.deepEqual(sent[0].body, { control: "human" })
  sent = host({ control: "bot" })
  assert.equal(await holdBrowser(config, "bot"), "bot")
})

test("an answer missing its page reads as a browser that is not running", async () => {
  host({ alive: false, url: "", title: "", frame_url: "", viewport: undefined })
  const page = await readBrowser(config)
  assert.equal(page.alive, false)
  assert.equal(page.url, "")
  assert.deepEqual(page.viewport, { w: 390, h: 844 })
})

test("the user's Chrome is read through its own route, for the task the row names", async () => {
  let sent = host({ frame_url: "http://browser.test/api/plugins/gots/webbridge/frame?token=t" })
  const page = await readChrome(config, "webbridge:task-3")
  assert.equal(sent[0].path, "/api/plugins/gots/webbridge/view")
  assert.equal(sent[0].method, "GET")
  assert.match(page.frame_url, /webbridge\/frame\?token=t$/)
  sent = host()
  await readChrome(config, "")
  assert.equal(sent[0].path, "/api/plugins/gots/webbridge/view", "no row: the newest task")
})

test("an input into the user's Chrome names the tab group the read drew", async () => {
  const sent = host({ control: "human", focus: null })
  const answer = await sendChromeInput(config, "gots-task-3", { type: "text", text: "hello" })
  assert.equal(sent[0].path, "/api/plugins/gots/webbridge/input")
  assert.deepEqual(sent[0].body, { group: "gots-task-3", action: { type: "text", text: "hello" } })
  assert.deepEqual(answer, { control: "human", focus: null })
})

test("a read of the user's Chrome carries why nothing is drawn, and whether a tap names a field", async () => {
  host({ alive: false, reason: "daemon_down", control: "human", group: "", fields: false })
  const page = await readChrome(config, "webbridge:task-3")
  assert.deepEqual([page.alive, page.reason, page.control], [false, "daemon_down", "human"])
  host({ alive: true, group: "gots-task-3" })
  const drawn = await readChrome(config, "")
  assert.equal(drawn.group, "gots-task-3")
  assert.equal(drawn.fields, true, "a host that names no such flag is one that answers a field")
  host({ alive: true, fields: false })
  assert.equal((await readChrome(config, "")).fields, false)
})
