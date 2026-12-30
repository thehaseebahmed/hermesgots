/**
 * The quiet sidebar (`quiet-side.tsx`): which threads its list holds and in what order, then what a
 * reader does with it in each of its three forms.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import {
  BUSY_THREADS,
  found,
  LIST_MOST,
  quietList,
  SAMPLE_THREADS,
  settled,
} from "@/components/quiet-side-data"
import { QuietSideScreen } from "@/components/quiet-side-screen"
import { DeviceProvider, type Device } from "@/components/responsive"
import type { QuietSideStart } from "@/components/use-quiet-side"

import { click, leave, mount, settle } from "./component-kit.tsx"

const find = (selector: string) => document.querySelector<HTMLElement>(selector)
const labelled = (name: string) => find(`button[aria-label="${name}"]`)
const row = (id: string) => find(`[data-thread="${id}"]`)
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-thread]")]
const field = () => find('input[aria-label="Find or start"]') as HTMLInputElement | null

const draw = (device: Device, start: QuietSideStart, body: () => Promise<void>) =>
  mount(
    <DeviceProvider device={device}>
      <QuietSideScreen start={start} />
    </DeviceProvider>,
    body,
  )

async function type(words: string) {
  await act(async () => {
    const input = field()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, words)
    input?.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

async function press(key: string, on: EventTarget | null = field(), more = {}) {
  await act(async () => {
    on?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }),
    )
  })
  await settle()
}

test("what needs the reader leads, and older threads give way to it", () => {
  const busy = quietList(BUSY_THREADS)
  assert.deepEqual(
    busy.live.map((t) => t.state),
    ["waiting", "waiting", "failed", "failed", "working", "working", "working"],
  )
  assert.equal(busy.rest.length, 3, "three others stay in reach")
  const day = quietList(SAMPLE_THREADS.hermes)
  assert.equal(day.live.length + day.rest.length, LIST_MOST)
  assert.deepEqual(
    day.rest.slice(0, 2).map((t) => t.title),
    ["Calendar sync", "Thermostat schedule"],
    "unread, then pinned",
  )
  assert.ok(day.more)
  assert.equal(quietList(SAMPLE_THREADS.courier).more, false)
})

test("the open thread is always listed, and only leaving it settles its news", () => {
  const { rest } = quietList(SAMPLE_THREADS.hermes, "Router for the attic")
  assert.ok(rest.some((t) => t.id === "Router for the attic"))
  const state = (id: string) => settled(SAMPLE_THREADS.hermes, id).find((t) => t.id === id)?.state
  assert.equal(state("Calendar sync"), "read")
  assert.equal(state("Heat pump quotes"), "waiting", "a question stands until it is answered")
})

test("the start of a word is found before the middle of one", () => {
  const titles = ["Projects", "Fix the router", "Rooms"].map((title) => ({ title }))
  assert.deepEqual(
    found(titles, "ro", 3).map((one) => one.title),
    ["Rooms", "Fix the router", "Projects"],
  )
  assert.deepEqual(found(titles, "  ", 3), [])
})

test("a row is its title and its state in words, nothing more", async () => {
  await draw("desktop", "day", async () => {
    assert.equal(row("Heat pump quotes")?.textContent, "Heat pump quotes, Needs you")
    assert.equal(row("Kitchen tap drip")?.textContent, "Kitchen tap drip")
  })
})

test("an opened thread keeps its place until another is opened", async () => {
  await draw("desktop", "day", async () => {
    const order = rows().map((r) => r.dataset.thread)
    await click(row("Calendar sync"))
    assert.equal(row("Calendar sync")?.getAttribute("aria-current"), "page")
    assert.deepEqual(
      rows().map((r) => r.dataset.thread),
      order,
    )
    await click(row("Old invoice"))
    assert.equal(row("Calendar sync")?.textContent, "Calendar sync", "its news is settled")
  })
})

test("Search opens the lit result, and starts a thread when nothing matches", async () => {
  await draw("desktop", "day", async () => {
    await click(labelled("Search"))
    await type("ro")
    await press("ArrowDown")
    await press("ArrowUp")
    await press("Enter")
    assert.equal(row("Router for the attic")?.getAttribute("aria-current"), "page")
    assert.equal(field(), null, "the head is back")
    await press("k", window, { ctrlKey: true })
    await type("Book the ferry")
    await press("Enter")
    assert.equal(row("Book the ferry")?.getAttribute("aria-current"), "page")
    await click(labelled("Search"))
    await press("Escape")
    assert.equal(field(), null)
  })
})

test("a place opened from More stands in for it at the foot", async () => {
  await draw("desktop", "places", async () => {
    const shelf = [
      ...document.querySelectorAll<HTMLElement>('nav[aria-label="Places"] button'),
    ].find((b) => b.textContent === "Shelf")
    await click(shelf ?? null)
    await leave()
    assert.ok(labelled("More, Shelf is open"))
  })
})

test("unpinning a place takes it off the foot", async () => {
  await draw("desktop", "edit", async () => {
    assert.ok(labelled("Canvas"))
    await click(find('[data-edit-place="canvas"]'))
    assert.equal(find('[data-edit-place="canvas"]')?.getAttribute("aria-pressed"), "false")
    assert.equal(labelled("Canvas"), null)
  })
})

test("the rail's list opens a thread and shuts", async () => {
  await draw("tablet", "day", async () => {
    assert.equal(rows().length, 0)
    await click(labelled("Threads, some need you"))
    await click(row("Heat pump quotes"))
    await leave()
    assert.equal(rows().length, 0)
  })
})

test("a thread opened from the phone's menu shuts the menu", async () => {
  await draw("phone", "day", async () => {
    await click(row("Kitchen tap drip"))
    await leave()
    assert.equal(find('aside[aria-label="Menu"]'), null)
  })
})

test("picking another bot brings its own threads", async () => {
  await draw("desktop", "roster", async () => {
    await click(find('[data-bot-id="courier"]'))
    assert.ok(row("Where is the parcel"))
    assert.equal(row("Calendar sync"), null)
  })
})
