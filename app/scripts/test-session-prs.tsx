/**
 * The pull request answers kept in memory between screens: which answer wins, whose it is, and when
 * it is dropped.
 */
import assert from "node:assert/strict"
import test, { afterEach, beforeEach } from "node:test"
import { act } from "react"

import { clearDeviceData, type Conversation } from "@/lib/db"
import { useSessionPrsGroups } from "@/screens/host-reads"
import { mount, settle, until } from "./component-kit"

const NOW = Date.now()
const realFetch = globalThis.fetch
const realNow = Date.now

interface Asked {
  key: string
  ids: string[]
  answer: (checks: string) => Promise<void>
}
let asked: Asked[] = []

beforeEach(() => {
  asked = []
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const ids = new URL(String(input)).searchParams.getAll("session")
    const key = new Headers(init?.headers).get("authorization") ?? ""
    return new Promise<Response>((resolve) => {
      asked.push({
        key,
        ids,
        answer: async (checks) => {
          const pr = {
            repo: "o/app",
            number: 1,
            title: "A PR",
            state: "open",
            checks,
            url: "https://github.com/o/app/pull/1",
          }
          await act(async () =>
            resolve(
              new Response(
                JSON.stringify({ prs: Object.fromEntries(ids.map((id) => [id, [pr]])) }),
              ),
            ),
          )
          await settle()
        },
      })
    })
  }) as typeof fetch
})
afterEach(async () => {
  globalThis.fetch = realFetch
  Date.now = realNow
  await clearDeviceData()
})

const host = (name: string, apiKey = "own") => ({ baseUrl: `https://${name}.invalid/v1`, apiKey })
const rows = (ids: string[]) =>
  ids.map((id) => ({ id, hermesSessionId: id, updatedAt: NOW }) as Conversation)

let reread = () => {}
let renders = 0
function Board({ on, ids = ["s1"] }: { on: ReturnType<typeof host>[]; ids?: string[] }) {
  const prs = useSessionPrsGroups(
    on.map((one) => ({ host: one, sessions: rows(ids) })),
    true,
    NOW,
  )
  reread = prs.reread
  renders += 1
  return (
    <>
      {on.map((one) => (
        <output key={one.baseUrl + one.apiKey} data-bot={one.apiKey}>
          {prs.forSession(one, ids[0])?.[0]?.checks ?? "none"}
        </output>
      ))}
    </>
  )
}
const drawn = (bot = "own") => document.querySelector(`[data-bot="${bot}"]`)?.textContent
const again = async () => {
  const before = asked.length
  await act(async () => reread())
  await until(() => asked.length > before, "the host is asked again")
}

test("an answer still on its way when the device is cleared is dropped", async () => {
  await mount(<Board on={[host("clear")]} />, async () => {
    await clearDeviceData()
    await asked[0].answer("success")
    assert.equal(drawn(), "none")
    await again()
    await asked[1].answer("success")
    assert.equal(drawn(), "success", "a read asked after the clear is kept")
  })
})

test("a newer answer wins within the same millisecond", async () => {
  Date.now = () => NOW
  await mount(<Board on={[host("tie")]} />, async () => {
    await asked[0].answer("success")
    await again()
    await asked[1].answer("failure")
    assert.equal(drawn(), "failure")
  })
})

test("a late answer to an older question does not replace a newer one", async () => {
  const on = [host("late")]
  await mount(
    <>
      <Board on={on} />
      <Board on={on} ids={["s1", "s2"]} />
    </>,
    async () => {
      await until(() => asked.length === 2, "both boards ask")
      await asked[1].answer("failure")
      await asked[0].answer("success")
      assert.equal(drawn(), "failure")
    },
  )
})

test("two bots on one host keep their own answers for an equal session id", async () => {
  await mount(<Board on={[host("shared", "ada"), host("shared", "ben")]} />, async () => {
    await until(() => asked.length === 2, "each bot asks")
    await asked[0].answer("failure")
    assert.equal(drawn("ada"), "failure")
    assert.equal(drawn("ben"), "none")
    await asked[1].answer("success")
    assert.equal(drawn("ada"), "failure")
    assert.equal(drawn("ben"), "success")
  })
})

test("a board of many sessions keeps every answer it draws", async () => {
  const ids = Array.from({ length: 2_001 }, (_, i) => `many-${i}`)
  await mount(<Board on={[host("many")]} ids={ids} />, async () => {
    await asked[0].answer("success")
    assert.equal(drawn(), "success")
  })
})

test("an unchanged answer draws nothing again", async () => {
  await mount(<Board on={[host("same")]} />, async () => {
    await asked[0].answer("success")
    await again()
    const before = renders
    await asked[1].answer("success")
    assert.equal(renders, before)
  })
})
