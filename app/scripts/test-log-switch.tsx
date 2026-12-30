/**
 * The log stays up when a side thread opens in its place. That thread draws its own newest rows,
 * not however many of the last chat's had been drawn by then.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { useLayoutEffect, useState } from "react"

import type { ChatDriver } from "@/chat-next/driver"
import type { Row } from "@/chat-next/fold"
import { readOnlySnapshot } from "@/chat-next/read-only"
import { BOTS } from "@/components/bots"
import { LiveChatLog } from "@/components/chat-log"
import { click, find, mount, until } from "./component-kit"
import { watchBoxes, type Watched } from "./test-observer"

const LONG = 60

/** A chat of `LONG` short messages, held whole. */
function chat(name: string): ChatDriver {
  const rows = Array.from({ length: LONG }, (_, at): Row => ({
    id: at + 1,
    role: at % 2 ? "assistant" : "user",
    content: `${name} ${at + 1}`,
    timestamp: at + 1,
  }))
  const snap = readOnlySnapshot(rows)
  return { subscribe: () => () => undefined, get: () => snap } as unknown as ChatDriver
}

const drawn = () => document.querySelectorAll("[data-row]").length
const noop = () => undefined
const parent = chat("Parent")
const side = chat("Side")
/** How many rows each commit put on the page. */
let commits: number[] = []
let watching: Watched | undefined
afterEach(() => watching?.restore())

function Page() {
  const [driver, setDriver] = useState(parent)
  useLayoutEffect(() => {
    commits.push(drawn())
  }, [driver])
  return (
    <main>
      <button onClick={() => setDriver(side)} />
      <LiveChatLog
        bot={BOTS[0]}
        driver={driver}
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

test("a chat opened where a long one was starts on its newest rows", async () => {
  watching = watchBoxes()
  commits = []
  await mount(<Page />, async () => {
    await until(() => drawn() > 0, "the first chat draws its newest rows")
    const opened = drawn()
    assert.ok(opened < LONG, "a chat opens on part of itself")
    assert.ok(
      [...document.querySelectorAll("[data-row]")].some((one) =>
        one.textContent?.startsWith("Parent 60"),
      ),
      "its newest row is drawn",
    )
    await click(find("main > button"))
    const texts = [...document.querySelectorAll("[data-row]")].map((one) => one.textContent ?? "")
    assert.ok(texts.some((text) => text.startsWith("Side 60")), "the side thread's newest row is drawn")
    assert.ok(!texts.some((text) => text.startsWith("Parent")), "the last chat's rows are gone")
    assert.ok(!texts.some((text) => text.startsWith("Side 30")), "it draws only its newest rows")
    const [, switched] = commits
    assert.equal(switched, opened, "and so does the one that takes its place")
  })
})
