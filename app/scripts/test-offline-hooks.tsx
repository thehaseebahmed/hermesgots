/**
 * The reads the Projects and Code places make, with a host that fails and a device that comes back: a
 * failure must not strand the screen for ever, and a network coming back must ask again
 * (`host-reads.ts`, ADR 0291, ADR 0292). Both are the review's own repros, at the component tier.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { forgetReach, noteAnswer, noteDevice } from "@/lib/reach"
import { useHostRead, useProjectList } from "@/screens/host-reads"
import { click, mount, until } from "./component-kit"

const HOST = { baseUrl: "https://read.example:8642/v1", apiKey: "k" }

test.beforeEach(() => forgetReach())

/** A read, counted as it is asked, answering what the case tells it to. */
function asked() {
  const state = { count: 0, fails: true, body: '{"projects":[]}' }
  const read = async () => {
    state.count += 1
    if (state.fails) throw new TypeError("Failed to fetch")
    return new Response(state.body, { headers: { "content-type": "application/json" } })
  }
  return { state, read }
}

test("a host that failed once is asked again when it answers, and the failure is said", async () => {
  const host = asked()
  globalThis.fetch = host.read as unknown as typeof fetch
  const Screen = () => {
    const [round, setRound] = useState(0)
    const list = useProjectList(HOST, true, `projects:${round}`)
    return (
      <div>
        <span data-failed>{String(list.failed)}</span>
        <span data-projects>{String(list.projects?.length ?? "none")}</span>
        <button type="button" onClick={() => setRound((n) => n + 1)}>
          again
        </button>
      </div>
    )
  }
  await mount(<Screen />, async () => {
    await until(
      () => document.querySelector("[data-failed]")?.textContent === "true",
      "the failure is said on the screen rather than left waiting",
    )
    const failed = host.state.count
    assert.ok(failed >= 1)

    // The host answers again; the press is the reader's Retry, and it must reach the host.
    host.state.fails = false
    await act(async () => noteAnswer({ baseUrl: HOST.baseUrl }))
    await click(document.querySelector("button"))
    await until(
      () => document.querySelector("[data-failed]")?.textContent === "false",
      "a press asks the host again rather than being refused by the screen's own state",
    )
    assert.ok(host.state.count > failed, "the host was asked again")
  })
})

test("a read made with no network is made again when the network comes back", async () => {
  const host = asked()
  host.state.fails = false
  globalThis.fetch = host.read as unknown as typeof fetch
  const Screen = () => {
    const files = useHostRead(HOST, {
      offered: true,
      read: (async () => ({ files: ["a"] })) as never,
      key: "files",
      cache: { kind: "profile-files", item: "p1" },
    })
    return <span data-files>{files.value ? "read" : files.failed ? "failed" : "waiting"}</span>
  }
  noteDevice(false)
  await mount(<Screen />, async () => {
    await until(
      () => document.querySelector("[data-files]")?.textContent === "failed",
      "with no network and no copy the page says it could not read",
    )
    await act(async () => noteDevice(true))
    await until(
      () => document.querySelector("[data-files]")?.textContent === "read",
      "coming back online asks again and draws the answer",
    )
  })
})
