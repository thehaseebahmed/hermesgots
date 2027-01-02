import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { BotCoin } from "@/components/bot-coin"
import { BottomSheet } from "@/components/sheets"
import { boardNeedsSend, forgetCommunity, useCommunity } from "@/lib/community"
import { readLocal } from "@/lib/local"
import { READY_FACES } from "@/lib/face"
import { click, find, mount, settle } from "./component-kit"

test("a still coin carries bc-still as a class of its own", async () => {
  await mount(<BotCoin face={READY_FACES[0]} label="Hermes" still />, async () => {
    assert.ok(find("svg")?.classList.contains("bc-still"))
  })
})

test("turning the board off is sent until the server's standing lands", () => {
  assert.equal(boardNeedsSend(false, undefined, false), true)
  assert.equal(boardNeedsSend(false, null, false), true)
  assert.equal(boardNeedsSend(false, { joined: false }, false), true)
  assert.equal(boardNeedsSend(false, { joined: false }, true), false)
  assert.equal(boardNeedsSend(true, { joined: false }, true), true)
})

test("with nothing cached the standing starts unread, and nothing is asked until enabled", async () => {
  localStorage.clear()
  const calls: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url))
    return new Response("{}", { status: 500 })
  }) as typeof fetch
  let seen: ReturnType<typeof useCommunity> | undefined
  function Probe({ on }: { on: boolean }) {
    seen = useCommunity(on)
    return null
  }
  try {
    await mount(<Probe on={false} />, async () => {
      assert.equal(seen?.me, undefined)
      assert.equal(seen?.read, false)
      assert.equal(calls.length, 0)
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("one account's standing never outlives its sign-out", async () => {
  localStorage.clear()
  const answers: ((response: Response) => void)[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => answers.push(resolve))) as unknown as typeof fetch
  const standing = () =>
    Response.json({ joined: true, login: "ada", totals: { today: 7, week: 7, month: 7 } })
  let seen: ReturnType<typeof useCommunity> | undefined
  let turn: (on: boolean) => void = () => undefined
  function Probe() {
    const [on, setOn] = useState(true)
    turn = setOn
    seen = useCommunity(on)
    return null
  }
  try {
    await mount(<Probe />, async () => {
      await act(async () => answers[0](standing()))
      await settle()
      assert.equal(seen?.read, true)
      await act(async () => turn(false))
      await act(async () => turn(true))
      assert.equal(seen?.read, false, "the next account's answer is waited for")
      forgetCommunity()
      await act(async () => answers[1](standing()))
      await settle()
      assert.equal(readLocal("community"), null, "a late answer is not kept for the next account")
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

test("an open sheet makes the screen behind it inert and gives focus back when it closes", async () => {
  function Screen() {
    const [open, setOpen] = useState(false)
    return (
      <div>
        <button type="button" id="opener" onClick={() => setOpen(true)}>
          Open
        </button>
        <input id="behind" />
        {open && (
          <BottomSheet label="Lost your code" onClose={() => setOpen(false)}>
            <button type="button" id="close" onClick={() => setOpen(false)}>
              Close
            </button>
          </BottomSheet>
        )}
      </div>
    )
  }
  await mount(<Screen />, async () => {
    const opener = find("#opener") as HTMLButtonElement
    await act(async () => opener.focus())
    await click(opener)
    assert.equal(find('[role="dialog"]')?.getAttribute("aria-modal"), "true")
    assert.ok(find("#behind")?.closest("[data-base-ui-inert]"), "the field behind is inert")
    assert.equal(document.activeElement?.id, "close")
    await click(find("#close"))
    await settle()
    assert.equal(find("#behind")?.closest("[data-base-ui-inert]"), null)
    assert.equal(document.activeElement?.id, "opener")
  })
})
