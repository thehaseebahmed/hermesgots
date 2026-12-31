/**
 * A long chat draws only the rows near the screen and stands the rest in at their height, keeps its
 * newest rows drawn and still lands a sent message at the bottom. This DOM has no layout, so the
 * test says which runs are near the screen, as the browser's observer would.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act, useState } from "react"

import type { ChatDriver } from "@/chat-next/driver"
import type { Row } from "@/chat-next/fold"
import { readOnlySnapshot } from "@/chat-next/read-only"
import { BOTS } from "@/components/bots"
import { LiveChatLog, type Finding } from "@/components/chat-log"
import { click, find, mount, until } from "./component-kit"
import { watchBoxes, type Watched } from "./test-observer"

/** Turns of one message each way: the log draws two rows for each, and a day line above them. */
const TURNS = 150
const TOTAL = TURNS * 2 + 1
/** No more rows than a screenful or two of the log shows. */
const BUDGET = 24
/** The log's own gap between two rows, as its `gap-4` sets it. */
const GAP = 16
/** One screenful shared across the rows of a run: what a run stands in at until it is drawn. */
const ROW_ESTIMATE = () => window.innerHeight / 12

const noop = () => undefined

/** A chat of `TURNS` turns, whose rows the test can add a sent message or an older page to. */
function chat(turns = TURNS) {
  let rows: Row[] = Array.from({ length: turns }, (_, at): Row[] => [
    {
      id: at * 2 + 1,
      role: "user",
      content: `Row ${at * 2 + 1}`,
      timestamp: Date.now() - 120_000 + at,
    },
    {
      id: at * 2 + 2,
      role: "assistant",
      content: `Row ${at * 2 + 2}`,
      timestamp: Date.now() - 120_000 + at,
    },
  ]).flat()
  /** The place of the first turn, which moves back as older pages land, so the turns keep their ids. */
  let origin = 0
  let snap = readOnlySnapshot(rows)
  const listeners = new Set<() => void>()
  const kept = () => ({ ...readOnlySnapshot(rows), origin })
  return {
    subscribe: (one: () => void) => {
      listeners.add(one)
      return () => listeners.delete(one)
    },
    get: () => snap,
    /** Sends a message, as the composer's press does. */
    say(content: string) {
      rows = [
        ...rows,
        { id: rows.length + 1, role: "user", content, timestamp: Date.now() - 1_000 },
      ]
      snap = kept()
      for (const one of [...listeners]) one()
    },
    /** Reads an older page of `count` rows in above the ones held on the host. */
    older(count: number) {
      const page = Array.from({ length: count }, (_, at): Row => ({
        id: 1000 + at,
        role: at % 2 ? "assistant" : "user",
        content: `Old ${at + 1}`,
        timestamp: Date.now() - 240_000 + at,
      }))
      rows = [...page, ...rows]
      origin -= count / 2
      snap = kept()
      for (const one of [...listeners]) one()
    },
  }
}

let watching: Watched | undefined
afterEach(() => watching?.restore())

/** Mounts the log of `driver` in a `main` scroller, as the chat screen holds it, and runs `body`. */
async function mountLog(
  driver: ChatDriver,
  body: () => Promise<void>,
  finding?: Finding,
) {
  await mount(
    <main>
      <LiveChatLog
        bot={BOTS[0]}
        driver={driver}
        finding={finding}
        onOlder={noop}
        onEarlier={noop}
        onRetry={noop}
        onResend={noop}
        onRemove={noop}
        onSteerQueued={noop}
        onRemoveQueued={noop}
      />
    </main>,
    body,
  )
}

const rowsDrawn = () => [...document.querySelectorAll<HTMLElement>("[data-row]")]
const away = () => [...document.querySelectorAll<HTMLElement>("[data-rows-away]")]
const logText = () => document.querySelector('[role="log"]')?.textContent ?? ""
/** Whether the log draws the row that says `Row <n>`. */
const says = (n: number) => new RegExp(`Row ${n}(?![0-9])`).test(logText())
/** Whether the log draws the words the reader sent. */
const sent = (words: string) => logText().includes(words)

test("a long chat draws only rows near the screen and keeps its height", async () => {
  watching = watchBoxes()
  const driver = chat()
  await mountLog(driver as unknown as ChatDriver, async () => {
    const drawn = rowsDrawn().length
    assert.ok(drawn > 0, "the newest rows are drawn")
    assert.ok(drawn <= BUDGET, `${drawn} of ${TOTAL} rows are drawn`)
    assert.ok(says(300), "the newest row is drawn")
    assert.ok(!says(2), "the oldest rows stand in")
    const stood = away()
    assert.ok(stood.length > 0, "the rest of the log stands in")
    const awayRows = stood.reduce((sum, one) => sum + Number(one.dataset.rowsAway), 0)
    assert.equal(awayRows, TOTAL - drawn, "the stand-ins cover every row not drawn")
    const tall = stood.reduce((sum, one) => sum + parseFloat(one.style.height), 0)
    const want = awayRows * ROW_ESTIMATE() + (awayRows - stood.length) * GAP
    assert.ok(
      Math.abs(tall - want) < 0.01,
      `the stand-ins stand as tall as the rows they cover: ${tall} for ${want}`,
    )

    // The reader scrolls to the top: the first rows are drawn and the ones left behind let go.
    await watching!.see((at) => at === 1)
    assert.ok(says(1), "the first rows are drawn")
    assert.ok(rowsDrawn().length <= BUDGET, "only the runs near the screen are drawn")
    assert.ok(says(300), "the newest rows stay drawn")
    await watching!.see((at) => at === 2)
    assert.ok(says(13), "a run the screen comes to is drawn")
    await watching!.see(() => false)
    assert.ok(!says(1) && !says(13), "runs out of reach are let go")
    assert.ok(says(300), "and the newest rows stay")
  })
})

test("a sent message lands at the bottom of a long chat", async () => {
  watching = watchBoxes()
  const driver = chat()
  await mountLog(driver as unknown as ChatDriver, async () => {
    await watching!.see((at) => at === 1)
    assert.ok(says(1), "the reader is at the top")
    await act(async () => driver.say("A new message"))
    await until(() => sent("A new message"), "the sent message is drawn")
    const last = rowsDrawn().at(-1)
    assert.match(last?.textContent ?? "", /A new message/, "the sent message is the last row drawn")
    // The message starts a run of its own, beside the two the budget covers.
    assert.ok(rowsDrawn().length <= BUDGET + 1, "the log still draws only its near rows")
  })
})

test("a reader keeps their row when older pages land above the stand-ins", async () => {
  watching = watchBoxes()
  const driver = chat()
  await mountLog(driver as unknown as ChatDriver, async () => {
    const main = document.querySelector("main") as HTMLElement
    let top = 500
    Object.defineProperty(main, "scrollTop", {
      configurable: true,
      get: () => top,
      set: (to: number) => {
        top = to
      },
    })
    Object.defineProperty(main, "scrollHeight", { configurable: true, get: () => 4000 })
    Object.defineProperty(main, "clientHeight", { configurable: true, get: () => 600 })
    await act(async () => void main.dispatchEvent(new Event("scroll")))
    assert.equal(top, 500, "the reader sits away from the end")
    await act(async () => driver.older(50))
    await until(() => says(300), "the newest row stays drawn")
    assert.ok(away().length > 0, "the rows read in stand in for what is not drawn")
    const moved = 50 * (ROW_ESTIMATE() + GAP)
    assert.ok(
      Math.abs(top - (500 + moved)) < 0.01,
      `the reader's row moved by the rows that landed above it: ${top} for ${500 + moved}`,
    )
  })
})

test("an older page from the same day leaves the first rows mounted", async () => {
  watching = watchBoxes()
  // One turn fewer than the rest, so the day line shares its run with the rows under it.
  const driver = chat(TURNS - 1)
  await mountLog(driver as unknown as ChatDriver, async () => {
    await watching!.see((at) => at === 0)
    const before = rowsDrawn().filter((row) => !row.dataset.row!.endsWith("-day"))
    assert.ok(says(1), "the reader is at the top")
    await act(async () => driver.older(50))
    const gone = before.filter((row) => !row.isConnected).map((row) => row.dataset.row)
    assert.deepEqual(gone, [])
  })
})

test("a search match outside the drawn window is drawn and stood on", async () => {
  watching = watchBoxes()
  const driver = chat()
  let found: { of: number; looking: boolean } | undefined
  const stood: Element[] = []
  const real = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    stood.push(this)
  }
  try {
    await mountLog(
      driver as unknown as ChatDriver,
      async () => {
        assert.ok(says(150), "the row holding the match is drawn")
        assert.ok(away().length > 0, "the rest of the log stands in")
        assert.ok(rowsDrawn().length <= BUDGET, "the drawn rows stay near a screenful")
        assert.deepEqual(found, { of: 1, looking: false }, "search is told what it found")
        const on = stood.at(-1)
        assert.ok(on, "the match is stood on")
        assert.match(on!.closest("[data-row]")?.textContent ?? "", /Row 150/)
      },
      { words: ["row", "150"], back: 0, onFound: (one) => (found = one) },
    )
  } finally {
    HTMLElement.prototype.scrollIntoView = real
  }
})

/** Runs the fake layout the window reads: a drawn run box measures 500px, everything else nothing. */
function fakeLayout() {
  const real = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const el = this as HTMLElement
    const height = el.tagName === "MAIN" ? 600 : el.querySelector("[data-row]") ? 500 : 0
    return {
      top: 1_000_000,
      bottom: 1_000_000 + height,
      height,
      left: 0,
      right: 0,
      width: 0,
      x: 0,
      y: 1_000_000,
      toJSON: () => ({}),
    } as DOMRect
  }
  return () => {
    Element.prototype.getBoundingClientRect = real
  }
}

test("a measured run keeps its stand-in height when an older page lands above it", async () => {
  watching = watchBoxes()
  const restore = fakeLayout()
  const driver = chat()
  try {
    await mountLog(driver as unknown as ChatDriver, async () => {
      await watching!.see((at) => at === 1)
      await watching!.see(() => false)
      const held = () => away().filter((one) => one.style.height === "500px").length
      assert.equal(held(), 1, "a run drawn and measured stands in at its height")
      await act(async () => driver.older(50))
      await until(() => says(300), "the newest row stays drawn")
      assert.equal(held(), 1, "the measured run keeps its height when older pages land")
    })
  } finally {
    restore()
  }
})

test("a chat switch starts the next chat at its own estimate, not the last chat's height", async () => {
  watching = watchBoxes()
  const restore = fakeLayout()
  const first = chat()
  const next = chat()
  const noop = () => undefined
  function Page() {
    const [driver, setDriver] = useState(first)
    return (
      <main>
        <button onClick={() => setDriver(next)} />
        <LiveChatLog
          bot={BOTS[0]}
          driver={driver as unknown as ChatDriver}
          onOlder={noop}
          onEarlier={noop}
          onRetry={noop}
          onResend={noop}
          onRemove={noop}
          onSteerQueued={noop}
          onRemoveQueued={noop}
        />
      </main>
    )
  }
  try {
    await mount(<Page />, async () => {
      await watching!.see((at) => at === 1)
      await watching!.see(() => false)
      const held = () => away().filter((one) => one.style.height === "500px").length
      assert.equal(held(), 1, "the first chat's run stands in at its height")
      await click(find("main > button"))
      await until(() => away().length > 0, "the side chat stands its runs in")
      assert.equal(held(), 0, "the side chat starts at its own estimate")
    })
  } finally {
    restore()
  }
})
