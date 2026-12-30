/**
 * The sidebar as the bot's day (`side-day.tsx`): the rules that decide what stands on the line and
 * what may be answered from the sidebar, then the moves a reader makes in each of its three forms.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { DeviceProvider, type Device } from "@/components/responsive"
import {
  answerable,
  answered,
  askOrder,
  dayLine,
  found,
  sampleDay,
  type Wait,
} from "@/components/side-day-data"
import { SideDayScreen } from "@/components/side-day-screen"
import type { SideDayStart } from "@/components/use-side-day"

import { click, leave, mount, settle } from "./component-kit.tsx"

const find = (selector: string) => document.querySelector<HTMLElement>(selector)
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null
const labelled = (name: string) => find(`button[aria-label="${name}"]`)
const row = (id: string) => find(`[data-day-item="${id}"]`)

const draw = (device: Device, start: SideDayStart, body: () => Promise<void>) =>
  mount(
    <DeviceProvider device={device}>
      <SideDayScreen start={start} />
    </DeviceProvider>,
    body,
  )

async function type(words: string) {
  const field = find('input[aria-label="Find or start"]') as HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, words)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

async function press(key: string, on: EventTarget = find("input") ?? window, more = {}) {
  await act(async () => {
    on.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }),
    )
  })
  await settle()
}

test("only an ask the card can show whole is answered from it", () => {
  const command = (text: string) => answerable({ type: "approval", command: text })
  const question = (...choices: string[]) => answerable({ type: "question", text: "?", choices })
  assert.ok(command("rm -rf node_modules"))
  assert.equal(command("x".repeat(161)), false, "a long command is read in its thread")
  assert.equal(command("a\nb\nc\nd\ne"), false, "and so is a script")
  assert.ok(question("Hotel", "Flat"))
  assert.equal(question(), false, "a question with no choices needs words")
  assert.equal(question("x".repeat(33)), false, "a choice is never cut short")
  assert.equal(question("1", "2", "3", "4", "5"), false)
})

test("the soonest to run out leads, then the longest wait", () => {
  const wait = (id: string, at: number, endsAt?: number) => ({ id, at, endsAt }) as Wait
  const order = askOrder([
    wait("late", 9),
    wait("early", 1),
    wait("hour", 5, 60),
    wait("soon", 8, 5),
  ])
  assert.deepEqual(
    order.map((w) => w.id),
    ["soon", "hour", "early", "late"],
  )
})

test("read work folds away, but never the thread that is open", () => {
  const { items } = sampleDay("hermes", 0)
  const ids = (current?: string) => dayLine(items, current).folded.map((i) => i.id)
  assert.ok(ids().includes("Old invoice"))
  assert.equal(ids().includes("Calendar sync"), false, "unread stays out")
  assert.equal(ids().includes("Flight prices"), false, "a failure stays out")
  assert.equal(ids("Old invoice").includes("Old invoice"), false)
})

test("an answer moves its thread from the waits to the work, once", () => {
  const day = sampleDay("hermes", 0)
  const next = answered(day, "Heat pump quotes", "You said yes")
  assert.equal(next.waits.length, day.waits.length - 1)
  assert.equal(next.items.at(-1)?.state, "working")
  assert.equal(answered(next, "Heat pump quotes", "again"), next)
})

test("the start of a word is found before the middle of one", () => {
  const titles = (query: string) =>
    found(
      ["Projects", "Fix the router", "Rooms"].map((title) => ({ title })),
      query,
      3,
    ).map((one) => one.title)
  assert.deepEqual(titles("ro"), ["Rooms", "Fix the router", "Projects"])
  assert.deepEqual(titles("  "), [])
})

for (const device of ["phone", "tablet", "desktop"] as const)
  test(`answering in place on a ${device} brings the next up and puts the thread to work`, async () => {
    await draw(device, "peek", async () => {
      await click(button("Klimahaus, Friday 14:00"))
      await leave()
      await leave()
      assert.ok(button("Allow once"), "the next card is up")
      if (device === "tablet") await click(labelled("The whole day"))
      assert.match(row("Heat pump quotes")?.textContent ?? "", /You said Klimahaus, Friday 14:00/)
    })
  })

test("the strip under the card brings the next one up without answering", async () => {
  await draw("desktop", "day", async () => {
    await click(button("1 more · Clean up old packages"))
    assert.ok(button("Allow once"))
    assert.ok(button("1 more · Heat pump quotes"), "and the first waits behind it")
  })
})

test("with today's plugin a question opens its thread rather than guessing its choices", async () => {
  await draw("desktop", "approve", async () => {
    assert.equal(document.querySelector("[data-step]"), null, "no steps are drawn")
    await click(button("Allow once"))
    await leave()
    assert.match(find('[aria-label="Needs you"]')?.textContent ?? "", /Awaiting your answer/)
    assert.ok(button("Answer in the thread"))
    assert.equal(button("Klimahaus, Friday 14:00"), null)
  })
})

test("nothing is answered while the bot is offline", async () => {
  await draw("desktop", "offline", async () => {
    assert.ok(find('[aria-label="Needs you"]'))
    assert.equal(button("Allow once"), null)
    assert.equal(button("Answer in the thread"), null)
  })
})

test("finished work is marked done in place, with an Undo", async () => {
  await draw("desktop", "day", async () => {
    await click(labelled("Mark Calendar sync done"))
    assert.equal(row("Calendar sync"), null, "it folds away")
    await click(button("Undo"))
    assert.ok(row("Calendar sync"))
  })
})

test("the field opens the lit result, and starts a thread when nothing matches", async () => {
  await draw("desktop", "day", async () => {
    await type("ro")
    const lit = () => find('[role="option"][aria-selected="true"]')?.textContent
    assert.match(lit() ?? "", /^Rooms|^Routines/)
    await press("ArrowUp")
    await press("ArrowUp")
    await press("ArrowUp")
    assert.match(lit() ?? "", /router/, "up goes on to the threads")
    await press("Enter")
    assert.equal(
      row("Fix the router’s DNS")?.querySelector("button")?.getAttribute("aria-current"),
      "page",
    )
    await type("Book the ferry")
    await press("Enter")
    assert.match(row("Book the ferry")?.textContent ?? "", /Starting/)
  })
})

test("Ctrl K reaches the field on a desktop, and opens it beside the rail on a tablet", async () => {
  await draw("desktop", "day", async () => {
    await press("k", window, { ctrlKey: true })
    assert.equal(document.activeElement?.getAttribute("aria-label"), "Find or start")
  })
  await draw("tablet", "day", async () => {
    assert.equal(find("input"), null)
    await press("k", window, { ctrlKey: true })
    assert.ok(find('input[aria-label="Find or start"]'))
  })
})

test("picking another bot brings its own day", async () => {
  await draw("desktop", "roster", async () => {
    await click(find('[data-bot-id="courier"]'))
    assert.equal(find('[aria-label="Switch bots"][role="dialog"]'), null)
    assert.ok(row("Collect the returns"))
    assert.equal(row("Calendar sync"), null)
  })
})

test("a thread opened from the phone's menu shuts the menu", async () => {
  await draw("phone", "day", async () => {
    await click(row("Flight prices")?.querySelector("button") ?? null)
    await leave()
    assert.equal(find('aside[aria-label="Menu"]'), null)
  })
})
