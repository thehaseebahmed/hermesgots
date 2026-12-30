/** A thread row's hold: a right-click selects without eating the next tap. */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { ThreadRow } from "@/components/thread-row"
import type { Thread } from "@/components/threads-data"
import { click, find, mount } from "./component-kit"

const thread: Thread = {
  id: "t1",
  kind: "chat",
  title: "Trip plans",
  line: "Booked",
  when: "1m",
  day: 0,
  group: "Today",
  pinned: false,
  muted: false,
  archived: false,
  unread: false,
} as Thread

test("a right-click selects the row, and the next tap still opens it", async () => {
  let opened = 0
  let held = 0
  await mount(
    <ThreadRow thread={thread} onOpen={() => (opened += 1)} onHold={() => (held += 1)} />,
    async () => {
      const row = find("button")
      await act(async () => {
        row!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
      })
      assert.equal(held, 1)
      await click(row)
      assert.equal(opened, 1)
    },
  )
})
